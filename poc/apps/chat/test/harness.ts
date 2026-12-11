import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { type INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OpenFgaClient } from '@openfga/sdk';
import { Db, Nats, Outbox, TunakoModule } from '@tunako-poc/server';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { ChatCards } from '../src/cards';
import { ChatController } from '../src/chat.controller';
import { ChatService } from '../src/chat.service';

const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:4132/postgres';
const FGA_URL = process.env.OPENFGA_URL ?? 'http://127.0.0.1:4180';
const ISSUER = 'http://localhost:4100';
const RESOURCE = 'urn:tunako:poc:api';

export interface ChatHarness {
  app: INestApplication;
  db: Db;
  outbox: Outbox;
  fga: OpenFgaClient;
  streamName: string;
  subjectPrefix: string;
  token(user: 'alice' | 'bob' | 'carol'): Promise<string>;
  teardown(): Promise<void>;
}

/**
 * The real chat app (real Postgres, NATS JetStream and OpenFGA) on throwaway resources: its own
 * database, its own stream and subject prefix, its own OpenFGA store (same model and base tuples as the
 * seed), and a local JWKS server so tokens are verified by the real AuthGuard without Tunako ID.
 */
export async function chatHarness(): Promise<ChatHarness> {
  const id = randomBytes(4).toString('hex');
  const dbName = `chat_test_${id}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  // OpenFGA: a store of its own.
  const storeName = `chat-test-${id}`;
  const lister = new OpenFgaClient({ apiUrl: FGA_URL });
  const store = await lister.createStore({ name: storeName });
  const fga = new OpenFgaClient({ apiUrl: FGA_URL, storeId: store.id });
  const model = JSON.parse(readFileSync(join(__dirname, '../../../infra/openfga/model.json'), 'utf8'));
  await fga.writeAuthorizationModel(model);
  await fga.write({
    writes: [
      ['user:alice', 'member', 'organization:acme'],
      ['user:bob', 'member', 'organization:acme'],
      ['user:carol', 'member', 'organization:acme'],
      ['organization:acme', 'org', 'channel:general'],
      ['user:alice', 'member', 'channel:direction'],
      ['user:bob', 'member', 'channel:direction'],
    ].map(([user, relation, object]) => ({ user, relation, object })),
  });

  // A JWKS endpoint for the AuthGuard.
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
  const jwks: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
  const jwksUrl = `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`;

  const streamName = `TEST_${id}`;
  const subjectPrefix = `chattest${id}`;

  @Module({
    imports: [
      TunakoModule.forRoot({
        app: 'chat',
        migrationsDir: join(__dirname, '..', 'migrations'),
        cards: ChatCards,
        webDir: '/nonexistent',
        config: {
          databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
          natsStream: streamName,
          natsSubjectPrefix: subjectPrefix,
          openfgaStoreName: storeName,
          oidcIssuer: ISSUER,
          oidcJwksUrl: jwksUrl,
          oidcResource: RESOURCE,
          relay: false,
        },
      }),
    ],
    controllers: [ChatController],
    providers: [ChatService],
  })
  class TestModule {}

  const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
  const app = moduleRef.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['config.json'] });
  await app.init();

  const names = { alice: 'Alice Martin', bob: 'Bob Durand', carol: 'Carol Petit' };
  return {
    app,
    db: app.get(Db),
    outbox: app.get(Outbox),
    fga,
    streamName,
    subjectPrefix,
    token: (user) =>
      new SignJWT({ name: names[user], org: 'acme' })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setSubject(user)
        .setIssuer(ISSUER)
        .setAudience(RESOURCE)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey),
    async teardown() {
      const { jsm } = await app.get(Nats).ready();
      await jsm.streams.delete(streamName).catch(() => undefined);
      await app.close();
      await new Promise((r) => jwks.close(r));
      await fga.deleteStore().catch(() => undefined);
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await a.end();
    },
  };
}

export async function waitFor(cond: () => Promise<boolean> | boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('waitFor timed out');
}
