import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  Events,
  Fga,
  isDeletedEvent,
  TUNAKO_CONFIG,
  type TunakoConfig,
  type TunakoEvent,
} from '@tunako/nest';
import type { PoolClient } from 'pg';
import { INBOX_CHANNEL } from './live';
import { docId, Meili, type SearchDoc } from './meili';

export const LINKS_DURABLE = 'hub-links';
export const SEARCH_DURABLE = 'hub-search';
export const INBOX_DURABLE = 'hub-inbox';

export interface Edge {
  urn: string;
  rel: string;
}

const titleOf = (text: string): string => [...text].slice(0, 80).join('');

/**
 * Three durable consumers, from the start of the stream (a hub started late catches up): `hub-links`
 * writes the edges, `hub-search` the Meilisearch documents, `hub-inbox` the "For you" items. Each is
 * idempotent on top of the kit's inbox dedupe.
 *
 * The hub indexes every app, enabled or not: hiding what belongs to a disabled app happens when the
 * answer is built (see queries.ts), so enabling the app later shows its history at once. On any
 * `.deleted` event the three forget the object.
 */
@Injectable()
export class HubConsumers implements OnModuleInit {
  constructor(
    private readonly events: Events,
    private readonly meili: Meili,
    private readonly fga: Fga,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.meili.ensureIndex();
    // The prefix is `tunako` unless a test gives its own stream another one.
    const prefix = this.cfg.natsSubjectPrefix;
    const ALL = [`${prefix}.>`];
    await this.events.subscribe({
      durable: LINKS_DURABLE,
      subjects: ALL,
      handler: (e, tx) => this.links(e, tx),
    });
    await this.events.subscribe({ durable: SEARCH_DURABLE, subjects: ALL, handler: (e) => this.search(e) });
    await this.events.subscribe({
      durable: INBOX_DURABLE,
      subjects: ['app.tunako.chat.message.created', 'app.tunako.tasks.task.created', `${prefix}.*.*.deleted`],
      handler: (e, tx) => this.inbox(e, tx),
    });
  }

  /**
   * One item per mentioned user who may see the message, one for a task's assignee (unless they created
   * it). "May see" is asked on the message's CHANNEL, not the message: Chat writes the message's own
   * OpenFGA tuple after its commit, so it may not exist yet when this event arrives; the channel's does.
   */
  async inbox(event: TunakoEvent, tx: PoolClient): Promise<void> {
    if (isDeletedEvent(event)) return this.forgetInbox(event.subject, tx);
    if (event.type === 'app.tunako.chat.message.created') {
      const { mentions = [], authorId, messageUrn, channelUrn } = event.data;
      for (const userId of mentions) {
        if (userId !== authorId && (await this.fga.canView(userId, channelUrn)))
          await this.addItem(tx, userId, 'mention', authorId, messageUrn);
      }
    } else if (event.type === 'app.tunako.tasks.task.created') {
      const { assigneeId, createdBy, taskUrn } = event.data;
      if (assigneeId && assigneeId !== createdBy)
        await this.addItem(tx, assigneeId, 'assigned', createdBy, taskUrn);
    }
  }

  private async addItem(tx: PoolClient, userId: string, reason: string, actorId: string, urn: string) {
    const { rowCount } = await tx.query(
      `INSERT INTO inbox_items (user_id, reason, actor_id, object_urn) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [userId, reason, actorId, urn],
    );
    if (rowCount) await notifyInbox(tx, userId, urn);
  }

  private async forgetInbox(urn: string, tx: PoolClient) {
    const { rows } = await tx.query<{ user_id: string }>(
      'DELETE FROM inbox_items WHERE object_urn = $1 RETURNING user_id',
      [urn],
    );
    for (const r of rows) await notifyInbox(tx, r.user_id, urn);
  }

  /** The edges an event states: subject -> every ref, plus a task's `sourceUrn` as rel `source`. */
  static edgesOf(event: TunakoEvent): Edge[] {
    const data = event.data as { refs?: Edge[]; sourceUrn?: string };
    const edges: Edge[] = (data.refs ?? []).map((r) => ({ urn: r.urn, rel: r.rel }));
    if (event.type.startsWith('app.tunako.tasks.task.') && data.sourceUrn) {
      if (!edges.some((e) => e.urn === data.sourceUrn && e.rel === 'source'))
        edges.push({ urn: data.sourceUrn, rel: 'source' });
    }
    return edges;
  }

  async links(event: TunakoEvent, tx: PoolClient): Promise<void> {
    if (isDeletedEvent(event)) {
      // Both directions: what the object cited and what cited it.
      await tx.query('DELETE FROM edges WHERE from_urn = $1 OR to_urn = $1', [event.subject]);
      return;
    }
    for (const e of HubConsumers.edgesOf(event)) {
      if (e.urn === event.subject) continue; // an object never links to itself
      await tx.query(
        `INSERT INTO edges (from_urn, to_urn, rel, event_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (from_urn, to_urn, rel) DO NOTHING`,
        [event.subject, e.urn, e.rel, event.id],
      );
    }
  }

  async search(event: TunakoEvent): Promise<void> {
    // Waits for the Meilisearch task: a failure throws, the inbox transaction rolls back, redelivery.
    if (isDeletedEvent(event)) return this.meili.remove(docId(event.subject));
    const doc = this.docFor(event);
    if (!doc) return;
    // A merge keeps what the created event indexed, and still yields a document if it was never seen.
    if (event.type === 'app.tunako.tasks.task.completed') await this.meili.merge([doc]);
    else await this.meili.upsert([doc]);
  }

  private docFor(event: TunakoEvent): SearchDoc | null {
    switch (event.type) {
      case 'app.tunako.chat.message.created': {
        const d = event.data;
        return {
          id: docId(d.messageUrn),
          urn: d.messageUrn,
          app: 'chat',
          type: 'message',
          title: titleOf(d.text),
          text: d.text,
        };
      }
      case 'app.tunako.tasks.task.created':
      case 'app.tunako.tasks.task.completed': {
        const d = event.data;
        const state = event.type === 'app.tunako.tasks.task.created' ? 'open' : 'done';
        return { id: docId(d.taskUrn), urn: d.taskUrn, app: 'tasks', type: 'task', title: d.title, state };
      }
      case 'app.tunako.drive.file.created': {
        const d = event.data;
        return {
          id: docId(d.fileUrn),
          urn: d.fileUrn,
          app: 'drive',
          type: 'file',
          title: d.name,
          text: d.textContent ?? '',
        };
      }
      default:
        return null;
    }
  }
}

/**
 * Tells the live stream that a user's inbox changed. `pg_notify` inside the transaction is delivered
 * only when it commits, so the browser never re-fetches an inbox that does not have the change yet.
 */
export function notifyInbox(db: Pick<PoolClient, 'query'>, userId: string, urn: string) {
  return db.query('SELECT pg_notify($1, $2)', [INBOX_CHANNEL, JSON.stringify({ userId, urn })]);
}
