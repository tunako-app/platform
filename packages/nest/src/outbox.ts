import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  assertValidEvent,
  type DeletedEventType,
  deletedTypeOf,
  type EventData,
  type EventType,
  parseUrn,
  type TunakoEnvelope,
} from '@tunako/contracts';
import type { PoolClient } from 'pg';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Db } from './db';
import { buildEvent, subjectForType } from './events';
import { Nats } from './nats';

/**
 * Transactional outbox. `add` writes the event into this service's `outbox` table inside the
 * caller's transaction; the relay (started at boot) publishes unsent rows to JetStream with
 * `Nats-Msg-Id = event id` (JetStream drops a duplicate publish inside its dedupe window) and stamps
 * `sent_at`. The envelope is validated with Ajv BEFORE it is stored, so a bad event fails the caller's
 * transaction instead of poisoning the outbox.
 */
@Injectable()
export class Outbox implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Outbox');
  private timer?: NodeJS.Timeout;
  private stopped = false;

  constructor(
    private readonly db: Db,
    private readonly nats: Nats,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  /**
   * Stores an event. Call it with the `client` of the transaction that makes the change:
   * `db.tx(async (c) => { await c.query(...); await outbox.add(c, type, subjectUrn, data, user.id); })`.
   * `actor` is the acting user id (`system` when none).
   */
  async add<T extends EventType | DeletedEventType>(
    client: PoolClient,
    type: T,
    subjectUrn: string,
    data: EventData<T>,
    actor = 'system',
  ): Promise<TunakoEnvelope<T>> {
    const event = buildEvent({
      org: this.cfg.org,
      app: this.cfg.app,
      type,
      subject: subjectUrn,
      actor,
      data,
    });
    assertValidEvent(event);
    await client.query('INSERT INTO outbox (id, type, subject, envelope) VALUES ($1, $2, $3, $4)', [
      event.id,
      event.type,
      event.subject,
      JSON.stringify(event),
    ]);
    return event;
  }

  /**
   * Announces the deletion of an object this app owns (`app.tunako.<app>.<type>.deleted`): the hub then
   * forgets its links, search document and inbox items. Same transaction rule as {@link add}.
   */
  addDeleted(client: PoolClient, subjectUrn: string, actor = 'system') {
    if (parseUrn(subjectUrn)?.app !== this.cfg.app) {
      throw new Error(`${this.cfg.app} cannot announce the deletion of ${subjectUrn}: it is not its object`);
    }
    return this.add(client, deletedTypeOf(subjectUrn), subjectUrn, {}, actor);
  }

  onModuleInit(): void {
    if (this.cfg.relay) this.start();
  }

  onModuleDestroy(): void {
    this.stop();
  }

  /** Starts the polling relay (every 250 ms, never overlapping). */
  start(intervalMs = 250): void {
    this.stopped = false;
    const tick = async () => {
      try {
        await this.relayOnce();
      } catch (err) {
        this.log.error(`relay failed, will retry: ${(err as Error).message}`);
      }
      if (!this.stopped) this.timer = setTimeout(tick, intervalMs);
    };
    this.timer = setTimeout(tick, 0);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /**
   * Publishes up to 100 unsent events in `seq` order and marks them sent, in one transaction holding a
   * row lock (`FOR UPDATE SKIP LOCKED`, so two relays never publish the same row at the same time).
   * Returns how many were published. If publishing throws midway the transaction rolls back and the
   * already-published ones are published again next time: harmless, JetStream dedupes on the msg id.
   * Ordering is by insert sequence, not commit order: two concurrent transactions can swap.
   */
  async relayOnce(): Promise<number> {
    await this.db.ready();
    const { js } = await this.nats.ready();
    return this.db.tx(async (c) => {
      const { rows } = await c.query<{ seq: string; id: string; type: string; envelope: TunakoEnvelope }>(
        'SELECT seq, id, type, envelope FROM outbox WHERE sent_at IS NULL ORDER BY seq LIMIT 100 FOR UPDATE SKIP LOCKED',
      );
      for (const row of rows) {
        await js.publish(subjectForType(row.type, this.cfg.natsSubjectPrefix), JSON.stringify(row.envelope), {
          msgID: row.id,
        });
        await c.query('UPDATE outbox SET sent_at = now() WHERE seq = $1', [row.seq]);
      }
      return rows.length;
    });
  }
}
