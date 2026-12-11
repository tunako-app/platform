import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  buildEvent,
  Db,
  Events,
  type EventType,
  Fga,
  Nats,
  subjectForType,
  TUNAKO_CONFIG,
  type TunakoConfig,
  TunakoModule,
  type Tuple,
} from '@tunako-poc/server';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HubModule } from '../src/hub.module';
import { INBOX_DURABLE, LINKS_DURABLE, SEARCH_DURABLE } from '../src/hub.service';
import { docId, Meili } from '../src/meili';
import { Queries } from '../src/queries.service';

// Real Postgres, NATS JetStream, OpenFGA and Meilisearch (npm run infra:up). Everything the test creates
// is its own: a throwaway database, a throwaway stream + subject prefix, a throwaway Meilisearch index,
// and OpenFGA tuples on synthetic object ids that are deleted afterwards.
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:4132/postgres';
const id = randomBytes(4).toString('hex');
const dbName = `hub_test_${id}`;
const INDEX = `objects_test_${id}`;
const WORD = `zqx${id}`; // a token no other document contains

const urn = (app: string, type: string, n: string) => `urn:tunako:acme:${app}:${type}:${n}-${id}`;
const MSG = urn('chat', 'message', 'm1'); // in channel:direction (alice and bob only)
const MSG_GENERAL = urn('chat', 'message', 'm2'); // in channel:general (everyone)
const TASK = urn('tasks', 'task', 't1'); // organization:acme
const FILE = urn('drive', 'file', 'f1'); // owner alice, reader bob
const rawId = (u: string) => u.split(':').slice(-1)[0];

const tuples: Tuple[] = [
  { user: 'channel:direction', relation: 'channel', object: `message:${rawId(MSG)}` },
  { user: 'channel:general', relation: 'channel', object: `message:${rawId(MSG_GENERAL)}` },
  { user: 'organization:acme', relation: 'org', object: `task:${rawId(TASK)}` },
  { user: 'user:alice', relation: 'owner', object: `file:${rawId(FILE)}` },
  { user: 'user:bob', relation: 'reader', object: `file:${rawId(FILE)}` },
];

describe('hub (real Postgres, JetStream, OpenFGA, Meilisearch)', () => {
  let mod: TestingModule;
  let cfg: TunakoConfig;
  let queries: Queries;
  let meili: Meili;
  let db: Db;
  let fga: Fga;
  let nats: Nats;

  const publish = async (event: ReturnType<typeof buildEvent>, msgID = event.id) => {
    const { js } = await nats.ready();
    await js.publish(subjectForType(event.type, cfg.natsSubjectPrefix), JSON.stringify(event), { msgID });
  };
  const ev = <T extends EventType>(type: T, subject: string, data: never, actor = 'alice') =>
    buildEvent({ org: 'acme', app: type.split('.')[2] as never, type, subject, actor, data });

  /** Both durables have handled everything published so far. */
  const drained = async () => {
    const { jsm } = await nats.ready();
    const end = Date.now() + 8_000;
    for (;;) {
      const infos = await Promise.all(
        [LINKS_DURABLE, SEARCH_DURABLE].map((d) => jsm.consumers.info(cfg.natsStream, d)),
      );
      const stream = (await jsm.streams.info(cfg.natsStream)).state.last_seq;
      // The inbox consumer only sees two subjects, so its position can trail the stream's last sequence.
      const inbox = await jsm.consumers.info(cfg.natsStream, INBOX_DURABLE);
      if (
        infos.every(
          (i) => i.num_pending === 0 && i.num_ack_pending === 0 && i.delivered.stream_seq >= stream,
        ) &&
        inbox.num_pending === 0 &&
        inbox.num_ack_pending === 0
      )
        return;
      if (Date.now() > end)
        throw new Error(
          `consumers did not drain: ${JSON.stringify(infos.map((i) => [i.num_pending, i.num_ack_pending, i.delivered.stream_seq]))} last_seq ${stream}`,
        );
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  beforeAll(async () => {
    process.env.MEILI_INDEX = INDEX;
    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    mod = await Test.createTestingModule({
      imports: [
        TunakoModule.forRoot({
          app: 'hub',
          migrationsDir: join(__dirname, '..', 'migrations'),
          config: {
            databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
            natsStream: `TEST_${id}`,
            natsSubjectPrefix: `tunakotest${id}`,
            relay: false,
          },
        }),
        HubModule,
      ],
    }).compile();
    await mod.init();
    cfg = mod.get(TUNAKO_CONFIG);
    queries = mod.get(Queries);
    meili = mod.get(Meili);
    db = mod.get(Db);
    fga = mod.get(Fga);
    nats = mod.get(Nats);
    await fga.write(tuples);
  });

  afterAll(async () => {
    await fga?.delete(tuples);
    await meili?.client.deleteIndex(INDEX).waitTask({ timeout: 30_000 });
    await mod?.get(Events).onModuleDestroy();
    try {
      const { jsm } = await nats.ready();
      await jsm.streams.delete(cfg.natsStream);
    } catch {
      // already gone
    }
    await mod?.close();
    const a = new pg.Client({ connectionString: ADMIN_URL });
    await a.connect();
    await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await a.end();
  });

  it('records edges from refs and from a task sourceUrn, without a duplicate when it is also a ref', async () => {
    await publish(
      ev('app.tunako.chat.message.created', MSG, {
        messageUrn: MSG,
        channelUrn: 'urn:tunako:acme:chat:channel:direction',
        authorId: 'alice',
        text: `see ${FILE} ${WORD} paperwork`,
        refs: [{ urn: FILE, rel: 'mentions' }],
      } as never),
    );
    await publish(
      ev('app.tunako.tasks.task.created', TASK, {
        taskUrn: TASK,
        title: `${WORD} chase the paperwork`,
        createdBy: 'alice',
        sourceUrn: MSG,
        refs: [{ urn: FILE, rel: 'mentions' }],
      } as never),
    );
    // sourceUrn also present in refs with rel source: still one edge
    const T2 = urn('tasks', 'task', 't2');
    await publish(
      ev('app.tunako.tasks.task.created', T2, {
        taskUrn: T2,
        title: 'second',
        createdBy: 'alice',
        sourceUrn: MSG,
        refs: [{ urn: MSG, rel: 'source' }],
      } as never),
    );
    await drained();
    const { rows } = await db.query<{ from_urn: string; to_urn: string; rel: string }>(
      'SELECT from_urn, to_urn, rel FROM edges ORDER BY from_urn, to_urn, rel',
    );
    expect(rows).toEqual(
      [
        { from_urn: MSG, to_urn: FILE, rel: 'mentions' },
        { from_urn: TASK, to_urn: FILE, rel: 'mentions' },
        { from_urn: TASK, to_urn: MSG, rel: 'source' },
        { from_urn: T2, to_urn: MSG, rel: 'source' },
      ].sort((a, b) => (a.from_urn + a.to_urn).localeCompare(b.from_urn + b.to_urn)),
    );
  });

  it('keeps one edge when the same event is delivered twice', async () => {
    const e = ev('app.tunako.chat.message.created', MSG_GENERAL, {
      messageUrn: MSG_GENERAL,
      channelUrn: 'urn:tunako:acme:chat:channel:general',
      authorId: 'bob',
      text: `hello ${WORD} everyone`,
      refs: [{ urn: FILE, rel: 'attachment' }],
    } as never);
    await publish(e, `${e.id}-a`);
    await publish(e, `${e.id}-b`); // distinct JetStream message, same event id
    await drained();
    const edges = await db.query('SELECT 1 FROM edges WHERE from_urn = $1', [MSG_GENERAL]);
    expect(edges.rowCount).toBe(1);
    const inbox = await db.query('SELECT consumer FROM inbox WHERE event_id = $1 ORDER BY consumer', [e.id]);
    expect(inbox.rows.map((r) => r.consumer)).toEqual([INBOX_DURABLE, LINKS_DURABLE, SEARCH_DURABLE]);
  });

  it('links: 400 for a bad URN, 403 when the user may not view the object, ends filtered per user', async () => {
    await expect(queries.links('bob', 'not-a-urn')).rejects.toBeInstanceOf(BadRequestException);
    await expect(queries.links('carol', FILE)).rejects.toBeInstanceOf(ForbiddenException);

    const bob = await queries.links('bob', FILE);
    expect(bob.incoming.map((e) => `${e.urn}|${e.rel}`).sort()).toEqual(
      [`${MSG}|mentions`, `${TASK}|mentions`, `${MSG_GENERAL}|attachment`].sort(),
    );
    expect(bob.outgoing).toEqual([]);

    // Carol may view the task and the general message, not the direction message nor (not asked) the file.
    const carolTask = await queries.links('carol', TASK);
    expect(carolTask.outgoing).toEqual([]); // TASK -> FILE hidden, TASK -> MSG hidden (direction)
    const bobTask = await queries.links('bob', TASK);
    expect(bobTask.outgoing.map((e) => e.urn).sort()).toEqual([FILE, MSG].sort());
    await expect(queries.links('carol', MSG)).rejects.toBeInstanceOf(ForbiddenException);
    expect((await queries.links('carol', MSG_GENERAL)).outgoing).toEqual([]);
  });

  it('search finds a message, a task and a file, and hides what the user cannot view', async () => {
    await publish(
      ev('app.tunako.drive.file.created', FILE, {
        fileUrn: FILE,
        name: `notes ${id}.txt`,
        ownerId: 'alice',
        mimeType: 'text/plain',
        size: 10,
        textContent: `the ${WORD} contract text`,
        refs: [],
      } as never),
    );
    await drained();
    expect(await queries.search('bob', '')).toEqual([]);
    const bob = await queries.search('bob', WORD);
    expect(bob.map((h) => h.urn).sort()).toEqual([FILE, MSG, MSG_GENERAL, TASK].sort());
    const file = bob.find((h) => h.urn === FILE);
    expect(file).toMatchObject({ app: 'drive', type: 'file', title: `notes ${id}.txt` });
    expect(file?.snippet).toContain(`<mark>${WORD}</mark>`);
    expect(bob.find((h) => h.urn === MSG)).toMatchObject({ app: 'chat', type: 'message' });
    expect(bob.find((h) => h.urn === TASK)).toMatchObject({ app: 'tasks', type: 'task' });

    const carol = await queries.search('carol', WORD);
    // not the file (alice + bob), not the message of channel direction
    expect(carol.map((h) => h.urn).sort()).toEqual([MSG_GENERAL, TASK].sort());
  });

  it('task.completed updates the state in the index', async () => {
    const doc = () => meili.index.getDocument(docId(TASK));
    expect((await doc()).state).toBe('open');
    await publish(
      ev(
        'app.tunako.tasks.task.completed',
        TASK,
        {
          taskUrn: TASK,
          title: `${WORD} chase the paperwork`,
          completedBy: 'bob',
          sourceUrn: MSG,
          refs: [],
        } as never,
        'bob',
      ),
    );
    await drained();
    const after = await doc();
    expect(after.state).toBe('done');
    expect(after.title).toBe(`${WORD} chase the paperwork`);
  });

  describe('inbox ("For you")', () => {
    const M = urn('chat', 'message', 'm3'); // in channel:direction, which carol is not a member of
    const T = urn('tasks', 'task', 't3');
    const T_SELF = urn('tasks', 'task', 't4');
    const message = (text: string, mentions: string[]) =>
      ev('app.tunako.chat.message.created', M, {
        messageUrn: M,
        channelUrn: 'urn:tunako:acme:chat:channel:direction',
        authorId: 'alice',
        text,
        mentions,
        refs: [],
      } as never);

    it('a mention makes one item for each mentioned user who may see the message', async () => {
      const e = message('ping <@bob> <@carol> <@alice>', ['bob', 'carol', 'alice']);
      await publish(e);
      await publish(e, `${e.id}-again`); // redelivered under another JetStream id: still one item
      await drained();
      const bob = await queries.inbox('bob');
      expect(bob.filter((i) => i.urn === M)).toEqual([
        expect.objectContaining({ reason: 'mention', actorId: 'alice', urn: M, read: false }),
      ]);
      // carol is not in #direction: she must not learn of the message. alice wrote it: no item for herself.
      expect((await queries.inbox('carol')).filter((i) => i.urn === M)).toEqual([]);
      expect((await queries.inbox('alice')).filter((i) => i.urn === M)).toEqual([]);
    });

    it('a message without mentions, or from before `mentions` existed, makes nothing', async () => {
      const before = (await queries.inbox('bob')).length;
      const old = ev('app.tunako.chat.message.created', urn('chat', 'message', 'm4'), {
        messageUrn: urn('chat', 'message', 'm4'),
        channelUrn: 'urn:tunako:acme:chat:channel:direction',
        authorId: 'alice',
        text: 'old',
        refs: [],
      } as never);
      await publish(old);
      await drained();
      expect((await queries.inbox('bob')).length).toBe(before);
    });

    it('a task makes an item for its assignee, unless they created it', async () => {
      await publish(
        ev('app.tunako.tasks.task.created', T, {
          taskUrn: T,
          title: 'assigned',
          createdBy: 'alice',
          assigneeId: 'bob',
          refs: [],
        } as never),
      );
      await publish(
        ev('app.tunako.tasks.task.created', T_SELF, {
          taskUrn: T_SELF,
          title: 'mine',
          createdBy: 'alice',
          assigneeId: 'alice',
          refs: [],
        } as never),
      );
      await drained();
      const bob = await queries.inbox('bob');
      expect(bob.find((i) => i.urn === T)).toMatchObject({
        reason: 'assigned',
        actorId: 'alice',
        read: false,
      });
      expect((await queries.inbox('alice')).find((i) => i.urn === T_SELF)).toBeUndefined();
    });

    it('lists newest first, and marking read only touches the caller', async () => {
      const bob = await queries.inbox('bob');
      expect(bob.map((i) => i.urn)).toEqual([T, M]); // the task arrived last
      await queries.markInboxRead('bob');
      expect((await queries.inbox('bob')).every((i) => i.read)).toBe(true);
      // carol's own (none here) and alice's are untouched: give alice an item and check it stays unread.
      const T2 = urn('tasks', 'task', 't5');
      await publish(
        ev(
          'app.tunako.tasks.task.created',
          T2,
          { taskUrn: T2, title: 'for alice', createdBy: 'bob', assigneeId: 'alice', refs: [] } as never,
          'bob',
        ),
      );
      await drained();
      await queries.markInboxRead('bob');
      expect((await queries.inbox('alice')).find((i) => i.urn === T2)?.read).toBe(false);
    });
  });
});
