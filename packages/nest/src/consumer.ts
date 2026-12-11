import { AckPolicy, DeliverPolicy } from '@nats-io/jetstream';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { type TunakoEvent, validateEvent } from '@tunako/contracts';
import type { PoolClient } from 'pg';
import { Apps } from './apps';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';
import { Db } from './db';
import { subjectForType } from './events';
import { Nats } from './nats';

export interface SubscribeOptions {
  /** Durable consumer name, unique per (service, purpose): `hub-links`, `chat-task-completed`. */
  durable: string;
  /** Event types (`app.tunako.tasks.task.completed`) and/or NATS subjects (`tunako.>`). */
  subjects: string[];
  /**
   * Runs once per event id, INSIDE the transaction that records the event in `inbox`. Use the given
   * client for the handler's own writes (and `outbox.add`) so they commit atomically with the dedupe
   * record. Throwing rolls everything back and the event is redelivered after 2 s.
   */
  handler: (event: TunakoEvent, tx: PoolClient) => Promise<void>;
}

const MAX_DELIVER = 10;

/**
 * Durable JetStream consumers with explicit ack and inbox dedupe. Every message is validated with Ajv
 * (envelope + data); an invalid one is logged and terminated (never redelivered, never crashes the
 * consumer). A valid one is deduplicated on `(durable, event id)` in the `inbox` table, so a
 * redelivery (or a double publish) runs the handler exactly once.
 */
@Injectable()
export class Events implements OnModuleDestroy {
  private readonly log = new Logger('Events');
  private readonly closers: Array<() => Promise<void>> = [];

  constructor(
    private readonly db: Db,
    private readonly nats: Nats,
    private readonly apps: Apps,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  /**
   * Creates (or reuses) the durable consumer and starts processing in the background.
   *
   * Does nothing when this service's own app is not enabled (`TUNAKO_APPS`): a disabled app consumes no
   * event, and no durable consumer is created for it. Events keep piling up in the stream, so when the
   * app is enabled later its durable is created at its first boot with `DeliverPolicy.All` and catches up
   * on everything it missed.
   */
  async subscribe(opts: SubscribeOptions): Promise<void> {
    if (!this.apps.isEnabled(this.cfg.app)) {
      this.log.log(`${this.cfg.app} is not enabled: consumer ${opts.durable} does not run`);
      return;
    }
    await this.db.ready();
    const { js, jsm } = await this.nats.ready();
    const subjects = opts.subjects.map((s) =>
      s.startsWith('app.tunako.') ? subjectForType(s, this.cfg.natsSubjectPrefix) : s,
    );
    const config = {
      durable_name: opts.durable,
      ack_policy: AckPolicy.Explicit,
      deliver_policy: DeliverPolicy.All,
      filter_subjects: subjects,
      max_deliver: MAX_DELIVER,
      ack_wait: 30_000_000_000, // ns
    };
    try {
      await jsm.consumers.add(this.cfg.natsStream, config);
    } catch {
      // Same durable name with a different config (subjects changed between runs): update it.
      await jsm.consumers.update(this.cfg.natsStream, opts.durable, config);
    }
    const consumer = await js.consumers.get(this.cfg.natsStream, opts.durable);
    const messages = await consumer.consume();
    this.closers.push(async () => {
      await messages.close();
    });
    void (async () => {
      for await (const m of messages) {
        await this.process(opts, m).catch((err) => {
          this.log.error(`${opts.durable}: processing failed: ${(err as Error).message}`);
          m.nak(2000);
        });
      }
    })();
    this.log.log(`consumer ${opts.durable} on ${subjects.join(', ')}`);
  }

  private async process(
    opts: SubscribeOptions,
    m: { string(): string; ack(): void; term(reason?: string): void; nak(delay?: number): void },
  ): Promise<void> {
    let raw: unknown;
    try {
      raw = JSON.parse(m.string());
    } catch {
      this.log.warn(`${opts.durable}: dropped a message that is not JSON`);
      m.term('not json');
      return;
    }
    const result = validateEvent(raw);
    if (!result.ok) {
      this.log.warn(`${opts.durable}: dropped an invalid event: ${result.errors.join('; ')}`);
      m.term('invalid event');
      return;
    }
    const { event } = result;
    await this.db.tx(async (tx) => {
      const ins = await tx.query(
        'INSERT INTO inbox (consumer, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [opts.durable, event.id],
      );
      if (ins.rowCount === 0) return; // already handled
      await opts.handler(event, tx);
    });
    m.ack();
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all(this.closers.map((c) => c().catch(() => undefined)));
  }
}
