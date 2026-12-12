import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { TunakoEvent } from '@tunako/contracts';
import type { PoolClient } from 'pg';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Events } from './consumer';
import { Db } from './db';
import { Nats } from './nats';

const TYPES = [
  'app.tunako.id.user.disabled',
  'app.tunako.id.user.compromised',
  'app.tunako.id.session.revoked',
];

/**
 * Which access tokens are dead although they have not expired. The guard asks `isRevoked` on every
 * request, so the answer comes from memory: two maps, loaded from the `revocations` table at boot,
 * updated the moment an event is handled and merged with the table every few seconds (another replica of this
 * service may have handled the event, the durable consumer is shared by the replicas).
 *
 * A user is revoked by `id.user.disabled`, `id.user.compromised` (all sessions, at the event's `time`)
 * or `id.session.revoked` (one `sid`, or all when `sid` is null, at `revokedAt`). A token is refused
 * when it was issued at or before that instant. `id.user.enabled` needs no handling: a token issued
 * after the enable is newer than the revocation, an older one must stay dead.
 *
 * The consumer starts from the beginning of the stream, so a service that boots late catches up, and
 * boot waits for it to do so before the service takes requests.
 */
@Injectable()
export class Revocations implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Revocations');
  /** user id -> latest revocation of all the user's sessions (ms). */
  private users = new Map<string, number>();
  /** `user id` + `\n` + `sid` -> latest revocation of that session (ms). */
  private sessions = new Map<string, number>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: Db,
    private readonly events: Events,
    private readonly nats: Nats,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.db.ready();
    await this.purge();
    await this.reload();
    this.timer = setInterval(() => {
      this.reload().catch((err) => this.log.error(`reload failed: ${(err as Error).message}`));
    }, this.cfg.revocationRefreshMs);
    this.timer.unref();
    await this.events.subscribe({
      durable: `${this.cfg.app}-revocations`,
      subjects: TYPES,
      handler: (event, tx) => this.record(event, tx),
    });
    await this.caughtUp();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  /** Was a token of `userId` (session `sid`, issued at `iat` seconds) revoked? No claim `iat` cannot be proven newer. */
  isRevoked(userId: string, sid: string | undefined, iat: number | undefined): boolean {
    const cutoff = Math.max(
      this.users.get(userId) ?? 0,
      sid ? (this.sessions.get(`${userId}\n${sid}`) ?? 0) : 0,
    );
    if (cutoff === 0) return false;
    return iat === undefined || iat * 1000 <= cutoff;
  }

  /** Stores the revocation an event announces and applies it to the memory at once. */
  async record(event: TunakoEvent, tx: PoolClient): Promise<void> {
    if (event.type === 'app.tunako.id.session.revoked') {
      const { userId, sid, revokedAt } = event.data;
      await this.save(tx, userId, sid, new Date(revokedAt));
    } else if (
      event.type === 'app.tunako.id.user.disabled' ||
      event.type === 'app.tunako.id.user.compromised'
    ) {
      await this.save(tx, event.data.userId, null, new Date(event.time));
    }
    await this.purge(tx);
  }

  private async save(tx: PoolClient, userId: string, sid: string | null, at: Date): Promise<void> {
    await tx.query(
      `INSERT INTO revocations (user_id, sid, revoked_at) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, (coalesce(sid, ''))) DO UPDATE
       SET revoked_at = GREATEST(revocations.revoked_at, EXCLUDED.revoked_at)`,
      [userId, sid, at],
    );
    const key = sid ? `${userId}\n${sid}` : userId;
    const map = sid ? this.sessions : this.users;
    map.set(key, Math.max(map.get(key) ?? 0, at.getTime()));
  }

  /** A token older than the maximum lifetime has expired anyway, so its revocation is useless. */
  private async purge(tx: { query: Db['query'] } = this.db): Promise<void> {
    await tx.query('DELETE FROM revocations WHERE revoked_at < now() - make_interval(secs => $1)', [
      this.cfg.tokenMaxAgeSeconds,
    ]);
  }

  private async reload(): Promise<void> {
    const { rows } = await this.db.query<{ user_id: string; sid: string | null; revoked_at: Date }>(
      'SELECT user_id, sid, revoked_at FROM revocations',
    );
    // Merge, never replace: an event handled a moment ago may not be committed (visible) yet.
    for (const r of rows) {
      const map = r.sid ? this.sessions : this.users;
      const key = r.sid ? `${r.user_id}\n${r.sid}` : r.user_id;
      map.set(key, Math.max(map.get(key) ?? 0, r.revoked_at.getTime()));
    }
  }

  /** Waits (at most 10 s) until the durable has handled everything the stream held at boot. */
  private async caughtUp(): Promise<void> {
    const { jsm } = await this.nats.ready();
    const durable = `${this.cfg.app}-revocations`;
    const end = Date.now() + 10_000;
    while (Date.now() < end) {
      const info = await jsm.consumers.info(this.cfg.natsStream, durable).catch(() => undefined);
      if (!info || (info.num_pending === 0 && info.num_ack_pending === 0)) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    this.log.warn(`${durable} is still catching up, the service starts anyway`);
  }
}
