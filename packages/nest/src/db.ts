import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import pg from 'pg';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';

// A `date` column is a calendar day, not an instant: keep Postgres' 'YYYY-MM-DD' text instead of letting
// node-postgres turn it into a Date at local midnight (which shifts the day in some time zones).
pg.types.setTypeParser(1082, (v) => v);

/** Kit-owned migrations (outbox, inbox). Resolved from dist/ -> ../migrations. */
export const KIT_MIGRATIONS_DIR = join(__dirname, '..', 'migrations');

/**
 * The service's Postgres pool plus the migration runner. Boot applies the kit's migrations, then the
 * app's `migrationsDir/*.sql` in filename order; each file runs in its own transaction and is recorded
 * in `_migrations`. A Postgres advisory lock serialises concurrent boots.
 */
@Injectable()
export class Db implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Db');
  readonly pool: pg.Pool;
  private migrated?: Promise<void>;

  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {
    this.pool = new pg.Pool({ connectionString: cfg.databaseUrl, max: 10 });
    this.pool.on('error', (err) => this.log.error(`idle client error: ${err.message}`));
  }

  async onModuleInit(): Promise<void> {
    await this.ready();
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  /** Resolves once migrations have run (memoized). Other kit services await it before touching tables. */
  ready(): Promise<void> {
    this.migrated ??= this.migrate();
    return this.migrated;
  }

  query<R extends pg.QueryResultRow = pg.QueryResultRow>(text: string, params?: unknown[]) {
    return this.pool.query<R>(text, params);
  }

  /** Runs `fn` in a transaction: COMMIT on return, ROLLBACK on throw. */
  async tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  private async connectWithRetry(): Promise<pg.PoolClient> {
    const deadline = Date.now() + 30_000;
    for (;;) {
      try {
        return await this.pool.connect();
      } catch (err) {
        if (Date.now() > deadline) throw err;
        this.log.warn(`postgres not reachable yet (${(err as Error).message}), retrying`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  private async migrate(): Promise<void> {
    const client = await this.connectWithRetry();
    try {
      await client.query('SELECT pg_advisory_lock(727274)');
      await client.query(
        'CREATE TABLE IF NOT EXISTS _migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
      );
      const done = new Set(
        (await client.query<{ name: string }>('SELECT name FROM _migrations')).rows.map((r) => r.name),
      );
      for (const [prefix, dir] of [
        ['kit', KIT_MIGRATIONS_DIR],
        ['app', this.cfg.migrationsDir],
      ] as const) {
        for (const file of listSql(dir)) {
          const name = `${prefix}/${file}`;
          if (done.has(name)) continue;
          await client.query('BEGIN');
          try {
            await client.query(readFileSync(join(dir, file), 'utf8'));
            await client.query('INSERT INTO _migrations (name) VALUES ($1)', [name]);
            await client.query('COMMIT');
            this.log.log(`migration applied: ${name}`);
          } catch (err) {
            await client.query('ROLLBACK');
            throw new Error(`migration ${name} failed: ${(err as Error).message}`);
          }
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock(727274)').catch(() => undefined);
      client.release();
    }
  }
}

function listSql(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
  } catch {
    return []; // an app without migrations yet
  }
}
