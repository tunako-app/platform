import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  Apps,
  type AuthUser,
  Db,
  Fga,
  INBOX_CHANGED,
  type LiveEvent,
  Nats,
  parseUrn,
  TUNAKO_CONFIG,
  type TunakoConfig,
  type TunakoEvent,
  validateEvent,
} from '@tunako/nest';
import pg from 'pg';
import { HUB_CONFIG, type HubConfig } from './meili';

/** The Postgres NOTIFY channel on which the inbox consumer announces a change (see `notifyInbox`). */
export const INBOX_CHANNEL = 'hub_inbox';

interface Client {
  user: AuthUser;
  send(chunk: string): void;
  end(): void;
  /** Events of one client are checked and sent one after the other, so they keep their order. */
  queue: Promise<void>;
}

const frame = (e: LiveEvent): string => `data: ${JSON.stringify(e)}\n\n`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * What `GET /api/live` reads from. ONE core NATS subscription on the whole event family and ONE Postgres
 * LISTEN serve every connected browser; each event is then filtered per client. The payload never leaves
 * the hub: a client only learns `{ type, subject }` and re-fetches what it shows.
 *
 * Core NATS (not a durable consumer): a stream is for what must not be missed, and a browser that was
 * offline refetches on reconnect anyway.
 */
@Injectable()
export class LiveBus implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('LiveBus');
  private readonly clients = new Set<Client>();
  private heartbeat?: NodeJS.Timeout;
  private listener?: pg.Client;
  private closed = false;

  constructor(
    private readonly nats: Nats,
    private readonly db: Db,
    private readonly fga: Fga,
    private readonly apps: Apps,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
    @Inject(HUB_CONFIG) private readonly hub: HubConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    const { nc } = await this.nats.ready();
    const sub = nc.subscribe(`${this.cfg.natsSubjectPrefix}.>`);
    void (async () => {
      for await (const m of sub) this.onEvent(m.string());
    })();
    await this.listen();
    this.heartbeat = setInterval(() => this.ping(), this.hub.heartbeatMs);
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    clearInterval(this.heartbeat);
    // An open stream would keep the HTTP server from closing.
    for (const c of this.clients) c.end();
    await this.listener?.end().catch(() => undefined);
  }

  /** A comment line: ignored by the browser, but keeps proxies from closing an idle stream. */
  private ping(): void {
    for (const c of this.clients) c.send(': ping\n\n');
  }

  /** Registers a connected browser; returns the function that unregisters it. */
  join(user: AuthUser, send: Client['send'], end: Client['end']): () => void {
    const client: Client = { user, send, end, queue: Promise.resolve() };
    this.clients.add(client);
    return () => this.clients.delete(client);
  }

  private onEvent(raw: string): void {
    let result: ReturnType<typeof validateEvent>;
    try {
      result = validateEvent(JSON.parse(raw));
    } catch {
      return;
    }
    if (!result.ok || !this.enabled(result.event.subject)) return;
    const event = result.event;
    for (const c of this.clients) {
      if (event.tunakoorg !== c.user.org) continue;
      c.queue = c.queue.then(() => this.deliver(c, event)).catch((e) => this.log.warn(`live: ${e.message}`));
    }
  }

  private async deliver(c: Client, event: TunakoEvent): Promise<void> {
    if (await this.mayView(c.user.id, event)) c.send(frame({ type: event.type, subject: event.subject }));
  }

  /**
   * An app writes the OpenFGA tuples of a new object after its own commit, so a `.created` event can
   * arrive a moment before the right to view it: ask again once before saying no.
   */
  private async mayView(userId: string, event: TunakoEvent): Promise<boolean> {
    const ask = () => this.fga.canView(userId, event.subject).catch(() => false);
    if (await ask()) return true;
    if (!event.type.endsWith('.created')) return false;
    await sleep(500);
    return ask();
  }

  private enabled(urn: string): boolean {
    const app = parseUrn(urn)?.app;
    return app !== undefined && this.apps.isEnabled(app);
  }

  private onInboxChanged(payload: string | undefined): void {
    const { userId, urn } = JSON.parse(payload ?? '{}') as { userId?: string; urn?: string };
    if (!userId || !urn || !this.enabled(urn)) return;
    for (const c of this.clients)
      if (c.user.id === userId) c.send(frame({ type: INBOX_CHANGED, subject: urn }));
  }

  /** LISTEN on its own connection, reopened if it drops (a pool client cannot hold a LISTEN). */
  private async listen(): Promise<void> {
    await this.db.ready();
    const client = new pg.Client({ connectionString: this.cfg.databaseUrl });
    client.on('notification', (m) => this.onInboxChanged(m.payload));
    const reopen = () => {
      if (!this.closed) setTimeout(() => this.listen().catch(reopen), 1000);
    };
    client.on('error', (err) => {
      this.log.warn(`listener lost: ${err.message}`);
      reopen();
    });
    await client.connect();
    await client.query(`LISTEN ${INBOX_CHANNEL}`);
    this.listener = client;
  }
}
