import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Db, Fga, Nats, Outbox, TunakoModule } from '@tunako-poc/server';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { TaskCards } from '../src/task-cards';
import { TasksController } from '../src/tasks.controller';
import { TasksService } from '../src/tasks.service';

const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:4132/postgres';
const ISSUER = 'http://localhost:4100';
const RESOURCE = 'urn:tunako:poc:api';

export interface Harness {
  app: INestApplication;
  db: Db;
  fga: Fga;
  nats: Nats;
  outbox: Outbox;
  streamName: string;
  /** A real signed access token (the real AuthGuard verifies it against a local JWKS server). */
  token(sub: string, name?: string): Promise<string>;
  teardown(): Promise<void>;
}

/**
 * The whole Tasks app on a throwaway database and a throwaway JetStream stream. The real AuthGuard
 * runs: tokens are signed with a key pair generated here and served as a JWKS by a local server. OpenFGA
 * is the real one (the seed's store); tasks get random ids so nothing collides with real data.
 */
export async function harness(): Promise<Harness> {
  const id = randomBytes(4).toString('hex');
  const dbName = `tasks_test_${id}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256', use: 'sig' };
  const jwks: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
  const jwksUrl = `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`;

  const streamName = `TEST_${id}`;
  const mod = await Test.createTestingModule({
    imports: [
      TunakoModule.forRoot({
        app: 'tasks',
        migrationsDir: join(__dirname, '..', 'migrations'),
        cards: TaskCards,
        config: {
          databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
          natsStream: streamName,
          natsSubjectPrefix: `tunakotest${id}`,
          oidcJwksUrl: jwksUrl,
          oidcIssuer: ISSUER,
          relay: false,
        },
      }),
    ],
    controllers: [TasksController],
    providers: [TasksService],
  }).compile();
  const app = mod.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['config.json'] });
  await app.init();

  const db = app.get(Db);
  const nats = app.get(Nats);
  return {
    app,
    db,
    fga: app.get(Fga),
    nats,
    outbox: app.get(Outbox),
    streamName,
    async token(sub, name = sub) {
      return new SignJWT({ name, org: 'acme' })
        .setProtectedHeader({ alg: 'RS256', kid: 'test' })
        .setSubject(sub)
        .setIssuer(ISSUER)
        .setAudience(RESOURCE)
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey);
    },
    async teardown() {
      const { jsm } = await nats.ready();
      await app.close();
      await jsm.streams.delete(streamName).catch(() => undefined);
      await new Promise((r) => jwks.close(r));
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await a.end();
    },
  };
}
