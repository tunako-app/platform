import { type JetStreamClient, type JetStreamManager, jetstream, jetstreamManager } from '@nats-io/jetstream';
import { connect, type NatsConnection } from '@nats-io/transport-node';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { TUNAKO_CONFIG, type TunakoConfig } from './config';

/**
 * The service's one NATS connection plus JetStream handles. `ready()` connects (retrying while NATS
 * is down) and ensures the stream `TUNAKO` (subjects `tunako.>`) exists. Memoized.
 */
@Injectable()
export class Nats implements OnModuleDestroy {
  private readonly log = new Logger('Nats');
  private started?: Promise<{ nc: NatsConnection; js: JetStreamClient; jsm: JetStreamManager }>;

  constructor(@Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig) {}

  ready() {
    this.started ??= this.start();
    return this.started;
  }

  private async start() {
    const deadline = Date.now() + 30_000;
    let nc: NatsConnection;
    for (;;) {
      try {
        nc = await connect({ servers: this.cfg.natsUrl, name: `tunako-${this.cfg.app}` });
        break;
      } catch (err) {
        if (Date.now() > deadline) throw err;
        this.log.warn(`nats not reachable yet (${(err as Error).message}), retrying`);
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    const jsm = await jetstreamManager(nc);
    const config = {
      name: this.cfg.natsStream,
      subjects: [`${this.cfg.natsSubjectPrefix}.>`],
    };
    try {
      await jsm.streams.info(this.cfg.natsStream);
    } catch {
      await jsm.streams.add(config);
      this.log.log(`stream ${config.name} created (${config.subjects.join(', ')})`);
    }
    return { nc, js: jetstream(nc), jsm };
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.started) return;
    const { nc } = await this.started;
    await nc.drain().catch(() => undefined);
  }
}
