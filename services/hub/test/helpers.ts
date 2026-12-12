import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { OpenFgaClient } from '@openfga/sdk';
import {
  buildEvent,
  type EventType,
  Fga,
  Nats,
  subjectForType,
  TUNAKO_CONFIG,
  type TunakoConfig,
  TunakoModule,
  type Tuple,
} from '@tunako/nest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import pg from 'pg';
import { INBOX_DURABLE, LINKS_DURABLE, SEARCH_DURABLE } from '../src/consumers';
import { HubModule } from '../src/hub.module';
import { Meili } from '../src/meili';

// Real Postgres, NATS JetStream, OpenFGA and Meilisearch (`npm run stack:services`). A test owns everything it
// creates: a database, a stream and subject prefix, a Meilisearch index and an OpenFGA store, all
// thrown away at the end, so tests never touch what a running stack uses.
const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres';
const FGA_URL = process.env.TEST_OPENFGA_URL ?? 'http://127.0.0.1:5180';
const MODEL = JSON.parse(
  readFileSync(join(__dirname, '../../../stack/openfga/model.json'), 'utf8'),
  (_k, v) => (v === null ? undefined : v),
);

export const waitFor = async (cond: () => Promise<boolean> | boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('waitFor timed out');
};

export const rawId = (urn: string) => urn.split(':').slice(-1)[0];

export type TestHub = Awaited<ReturnType<typeof startHub>>;

/** The hub as a real HTTP server on a free port, with its own database, stream, index and OpenFGA store. */
export async function startHub(env: Record<string, string> = {}, config: Partial<TunakoConfig> = {}) {
  const id = randomBytes(4).toString('hex');
  const dbName = `hub_test_${id}`;
  const storeName = `hub-test-${id}`;
  const indexName = `objects_test_${id}`;
  Object.assign(process.env, { MEILI_INDEX: indexName, ...env });

  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const fgaAdmin = new OpenFgaClient({ apiUrl: FGA_URL });
  const storeId = (await fgaAdmin.createStore({ name: storeName })).id;
  await new OpenFgaClient({ apiUrl: FGA_URL, storeId }).writeAuthorizationModel(MODEL);

  // Tunako ID stand-in: a JWKS endpoint and a key to sign tokens with.
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const jwks: Server = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [jwk] }));
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));

  const module = await Test.createTestingModule({
    imports: [
      TunakoModule.forRoot({
        app: 'hub',
        migrationsDir: join(__dirname, '..', 'migrations'),
        config: {
          databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
          natsStream: `TEST_${id}`,
          natsSubjectPrefix: `tunakotest${id}`,
          openfgaUrl: FGA_URL,
          openfgaStoreName: storeName,
          oidcJwksUrl: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`,
          relay: false,
          ...config,
        },
      }),
      HubModule,
    ],
  }).compile();
  const app: INestApplication = module.createNestApplication();
  app.setGlobalPrefix('api', { exclude: ['config.json'] });
  await app.listen(0, '127.0.0.1');
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  const cfg = app.get<TunakoConfig>(TUNAKO_CONFIG);
  const nats = app.get(Nats);
  const fga = app.get(Fga);
  const meili = app.get(Meili);
  const tuples: Tuple[] = [];

  return {
    app,
    url,
    cfg,
    nats,
    fga,
    meili,
    /** A bearer token for `userId`, issued at `iat` (epoch seconds, default now). */
    token: (userId: string, iat = Math.floor(Date.now() / 1000)) =>
      new SignJWT({ name: userId, org: 'acme' })
        .setIssuedAt(iat)
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer(cfg.oidcIssuer)
        .setAudience(cfg.oidcResource)
        .setSubject(userId)
        .setExpirationTime('10m')
        .sign(privateKey),
    /** Writes OpenFGA tuples, removed with the store at the end. */
    async grant(t: Tuple[]) {
      tuples.push(...t);
      await fga.write(t);
    },
    async publish(event: ReturnType<typeof buildEvent>, msgID = event.id) {
      const { js } = await nats.ready();
      await js.publish(subjectForType(event.type, cfg.natsSubjectPrefix), JSON.stringify(event), { msgID });
    },
    event<T extends EventType>(type: T, subject: string, data: never, actor = 'alice') {
      return buildEvent({ org: 'acme', app: type.split('.')[2], type, subject, actor, data });
    },
    /** The three durables have handled everything published so far. */
    async drained() {
      const { jsm } = await nats.ready();
      const last = (await jsm.streams.info(cfg.natsStream)).state.last_seq;
      await waitFor(async () => {
        const infos = await Promise.all(
          [LINKS_DURABLE, SEARCH_DURABLE, INBOX_DURABLE].map((d) => jsm.consumers.info(cfg.natsStream, d)),
        );
        // The inbox consumer sees a few subjects only, so its position can trail the stream's last sequence.
        return infos.every(
          (i, n) =>
            i.num_pending === 0 && i.num_ack_pending === 0 && (n === 2 || i.delivered.stream_seq >= last),
        );
      });
    },
    async stop() {
      await app.close();
      await new Promise((r) => jwks.close(r));
      await meili.client.deleteIndex(indexName).waitTask({ timeout: 30_000 });
      await new OpenFgaClient({ apiUrl: FGA_URL, storeId }).deleteStore();
      const a = new pg.Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await a.end();
    },
  };
}

/** What a browser does: `fetch` with the bearer token, read the stream, keep every `data:` message. */
export async function openLive(hub: TestHub, userId: string) {
  const abort = new AbortController();
  const res = await fetch(`${hub.url}/api/live`, {
    headers: { Authorization: `Bearer ${await hub.token(userId)}` },
    signal: abort.signal,
  });
  const live = { status: res.status, events: [] as Array<{ type: string; subject: string }>, raw: '' };
  void (async () => {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        live.raw += decoder.decode(chunk, { stream: true });
        live.events = live.raw
          .split('\n')
          .filter((l) => l.startsWith('data: '))
          .map((l) => JSON.parse(l.slice(6)));
      }
    } catch {
      // aborted by close()
    }
  })();
  return { live, close: () => abort.abort() };
}
