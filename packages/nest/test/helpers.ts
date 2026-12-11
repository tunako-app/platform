import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { Apps } from '../src/apps';
import { loadConfig, type TunakoConfig } from '../src/config';
import { Events } from '../src/consumer';
import { Db } from '../src/db';
import { Nats } from '../src/nats';
import { Outbox } from '../src/outbox';

const ADMIN_URL = process.env.TEST_ADMIN_DATABASE_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres';

export interface Harness {
  cfg: TunakoConfig;
  db: Db;
  nats: Nats;
  outbox: Outbox;
  events: Events;
  teardown(): Promise<void>;
}

/**
 * A throwaway database and a throwaway JetStream stream (own subject prefix), so tests never touch
 * the stream or databases the real services use. Needs the infra from `npm run infra:up`.
 */
export async function harness(overrides: Partial<TunakoConfig> = {}): Promise<Harness> {
  const id = randomBytes(4).toString('hex');
  const dbName = `kit_test_${id}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  await admin.end();

  const cfg = loadConfig({
    app: 'chat',
    migrationsDir: '/nonexistent',
    overrides: {
      databaseUrl: ADMIN_URL.replace(/\/postgres$/, `/${dbName}`),
      natsStream: `TEST_${id}`,
      natsSubjectPrefix: `tunakotest${id}`,
      relay: false,
      ...overrides,
    },
  });
  const db = new Db(cfg);
  await db.ready();
  const nats = new Nats(cfg);
  const outbox = new Outbox(db, nats, cfg);
  const events = new Events(db, nats, new Apps(cfg), cfg);
  return {
    cfg,
    db,
    nats,
    outbox,
    events,
    async teardown() {
      outbox.stop();
      await events.onModuleDestroy();
      try {
        const { jsm } = await nats.ready();
        await jsm.streams.delete(cfg.natsStream);
      } catch {
        // stream already gone
      }
      await nats.onModuleDestroy();
      await db.onModuleDestroy();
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
