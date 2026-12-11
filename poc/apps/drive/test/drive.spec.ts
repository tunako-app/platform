import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  CARD_PROVIDER,
  Db,
  Fga,
  loadConfig,
  Nats,
  Outbox,
  RefsController,
  TUNAKO_CONFIG,
} from '@tunako-poc/server';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DriveCards } from '../src/cards';
import { Directory } from '../src/directory';
import { FilesController } from '../src/files.controller';

// Real Postgres (throwaway database), real OpenFGA (the seeded store), real NATS (own stream, never
// published to: the relay is off, the test reads the outbox table). Needs `npm run infra:up` + seed.
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:4132/postgres';
const NAMES: Record<string, string> = { alice: 'Alice Martin', bob: 'Bob Durand', carol: 'Carol Petit' };

describe('drive (real Postgres + OpenFGA)', () => {
  const id = randomBytes(4).toString('hex');
  const dbName = `drive_test_${id}`;
  let app: INestApplication;
  let db: Db;
  let fga: Fga;

  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const cfg = loadConfig({
      app: 'drive',
      migrationsDir: join(__dirname, '..', 'migrations'),
      overrides: {
        databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
        natsStream: `TEST_${id}`,
        natsSubjectPrefix: `tunakotest${id}`,
        relay: false,
      },
    });
    const mod = await Test.createTestingModule({
      controllers: [FilesController, RefsController],
      providers: [
        { provide: TUNAKO_CONFIG, useValue: cfg },
        Db,
        Nats,
        Outbox,
        Fga,
        DriveCards,
        { provide: CARD_PROVIDER, useExisting: DriveCards },
        // The directory is Tunako ID's: a fixed one here, the real call is covered by the live run.
        {
          provide: Directory,
          useValue: { list: async () => Object.keys(NAMES).map((i) => ({ id: i, name: NAMES[i] })) },
        },
        {
          // The caller is named by the `x-user` header: the JWT check is the kit's, tested there.
          provide: APP_GUARD,
          useValue: {
            canActivate(ctx: {
              switchToHttp(): { getRequest(): { headers: Record<string, string>; user?: unknown } };
            }) {
              const req = ctx.switchToHttp().getRequest();
              const uid = req.headers['x-user'];
              req.user = { id: uid, name: NAMES[uid] ?? uid, org: 'acme' };
              return true;
            },
          },
        },
      ],
    }).compile();
    // the kit's bootstrap raises the JSON limit to 2 MB; do the same here
    app = mod.createNestApplication<NestExpressApplication>({ bodyParser: false });
    app.useBodyParser('json', { limit: '2mb' });
    await app.init();
    db = app.get(Db);
    fga = app.get(Fga);
  });

  afterAll(async () => {
    await app?.close();
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.end();
  });

  const as = (user: string) => ({
    post: (url: string) => request(app.getHttpServer()).post(url).set('x-user', user),
    get: (url: string) => request(app.getHttpServer()).get(url).set('x-user', user),
  });
  const events = async (type: string) =>
    (
      await db.query<{ envelope: { type: string; tunakoactor: string; data: Record<string, unknown> } }>(
        'SELECT envelope FROM outbox WHERE type = $1 ORDER BY seq',
        [type],
      )
    ).rows.map((r) => r.envelope);

  let fileId = '';
  let fileUrn = '';

  it('create: inserts the file, the created event (first 4 KB, actor = user) and the owner tuple', async () => {
    const text = `# Budget\n${'x'.repeat(5000)}`;
    const res = await as('alice').post('/files').send({ name: 'Budget 2027.md', content: text });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      name: 'Budget 2027.md',
      ownerId: 'alice',
      mimeType: 'text/markdown',
      size: text.length,
      isOwner: true,
    });
    fileId = res.body.id;
    fileUrn = res.body.urn;
    expect(fileUrn).toBe(`urn:tunako:acme:drive:file:${fileId}`);

    const created = await events('app.tunako.drive.file.created');
    expect(created).toHaveLength(1);
    expect(created[0].tunakoactor).toBe('alice');
    expect(created[0].data).toMatchObject({ fileUrn, name: 'Budget 2027.md', ownerId: 'alice', refs: [] });
    expect((created[0].data.textContent as string).length).toBe(4096);

    expect(await fga.check('user:alice', 'owner', `file:${fileId}`)).toBe(true);
    expect(await fga.check('user:bob', 'viewer', `file:${fileId}`)).toBe(false);
  });

  it('share: only the owner; a stranger and a reader get 403 and nothing is written', async () => {
    expect((await as('bob').post(`/files/${fileId}/share`).send({ userId: 'carol' })).status).toBe(403);
    expect((await as('carol').post(`/files/${fileId}/share`).send({ userId: 'carol' })).status).toBe(403);
    expect(await fga.check('user:carol', 'reader', `file:${fileId}`)).toBe(false);
    expect(await events('app.tunako.drive.file.shared')).toHaveLength(0);
  });

  it('share: validates the target (self, unknown user, missing)', async () => {
    expect((await as('alice').post(`/files/${fileId}/share`).send({ userId: 'alice' })).status).toBe(400);
    expect((await as('alice').post(`/files/${fileId}/share`).send({ userId: 'mallory' })).status).toBe(400);
    expect((await as('alice').post(`/files/${fileId}/share`).send({})).status).toBe(400);
  });

  it('share: the owner writes the reader tuple and the shared event', async () => {
    const res = await as('alice').post(`/files/${fileId}/share`).send({ userId: 'bob' });
    expect(res.status).toBe(204);
    expect(await fga.check('user:bob', 'reader', `file:${fileId}`)).toBe(true);
    const shared = await events('app.tunako.drive.file.shared');
    expect(shared).toHaveLength(1);
    expect(shared[0].tunakoactor).toBe('alice');
    expect(shared[0].data).toMatchObject({ fileUrn, userId: 'bob', refs: [] });
    // sharing again is a no-op: no second event
    expect((await as('alice').post(`/files/${fileId}/share`).send({ userId: 'bob' })).status).toBe(204);
    expect(await events('app.tunako.drive.file.shared')).toHaveLength(1);
  });

  it('card: 200 for the owner and the reader, with name, subtitle, preview and url', async () => {
    for (const user of ['alice', 'bob']) {
      const res = await as(user).get(`/refs/describe?urn=${encodeURIComponent(fileUrn)}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        urn: fileUrn,
        app: 'drive',
        type: 'file',
        title: 'Budget 2027.md',
        url: `http://localhost:4103/r/${fileUrn}`,
      });
      expect(res.body.subtitle).toMatch(/^Markdown, \d\.\d KB$/);
      expect(res.body.preview).toHaveLength(280);
      expect(res.body.preview.startsWith('# Budget')).toBe(true);
    }
  });

  it('card: a stranger gets 403 with exactly { urn, restricted: true }', async () => {
    const res = await as('carol').get(`/refs/describe?urn=${encodeURIComponent(fileUrn)}`);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ urn: fileUrn, restricted: true });
    expect(JSON.stringify(res.body)).not.toContain('Budget');
  });

  it('content and metadata follow the same access rule; the list shows owned and shared files', async () => {
    expect((await as('bob').get(`/files/${fileId}/content`)).text.startsWith('# Budget')).toBe(true);
    expect((await as('carol').get(`/files/${fileId}/content`)).status).toBe(403);
    expect((await as('carol').get(`/files/${fileId}`)).status).toBe(403);
    expect((await as('bob').get(`/files/not-a-uuid`)).status).toBe(403);

    const bob = await as('bob').get('/files');
    expect(bob.body.map((f: { id: string }) => f.id)).toContain(fileId);
    expect(bob.body.find((f: { id: string }) => f.id === fileId).isOwner).toBe(false);
    expect((await as('carol').get('/files')).body.map((f: { id: string }) => f.id)).not.toContain(fileId);
  });

  it('list is newest first', async () => {
    await as('alice').post('/files').send({ name: 'second.txt', content: 'two' });
    const mine = (await as('alice').get('/files')).body as Array<{ name: string }>;
    expect(mine[0].name).toBe('second.txt');
  });

  it('limits: 1 MB of text is accepted, one byte more is not; only text/plain and text/markdown', async () => {
    const ok = await as('alice')
      .post('/files')
      .send({ name: 'big.txt', content: 'a'.repeat(1024 * 1024) });
    expect(ok.status).toBe(201);
    expect(ok.body.size).toBe(1024 * 1024);
    const tooBig = await as('alice')
      .post('/files')
      .send({ name: 'big.txt', content: 'a'.repeat(1024 * 1024 + 1) });
    expect(tooBig.status).toBe(400);
    // multibyte: 600k characters of 2 bytes each is over 1 MB although under 1M characters
    const wide = await as('alice')
      .post('/files')
      .send({ name: 'w.txt', content: 'é'.repeat(600_000) });
    expect(wide.status).toBe(400);
    for (const mimeType of ['application/pdf', 'image/png', 'text/html']) {
      const res = await as('alice').post('/files').send({ name: 'x', content: 'x', mimeType });
      expect(res.status).toBe(400);
    }
    expect((await as('alice').post('/files').send({ name: 'bin.txt', content: 'a\u0000b' })).status).toBe(
      400,
    );
    expect((await as('alice').post('/files').send({ name: '', content: 'x' })).status).toBe(400);
    expect((await as('alice').post('/files').send({ name: 'n', content: 5 })).status).toBe(400);
  });
});
