import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Events, Fga, TUNAKO_CONFIG, type TunakoConfig, type TunakoEvent } from '@tunako-poc/server';
import type { PoolClient } from 'pg';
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
 * Two durable consumers on every event, from the start of the stream (a hub started late catches up):
 * `hub-links` writes the edges, `hub-search` writes the Meilisearch documents. Both are idempotent on
 * their own (edges are unique, documents are keyed by the URN's sha1) on top of the kit's inbox dedupe.
 * A third, `hub-inbox`, reads only messages and new tasks and fills the "For you" inbox.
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
    // Every event of the family, whatever its type: both durables read the whole `tunako.>` stream
    // (the prefix is `tunako` unless a test gives its own stream another one).
    const ALL = [`${this.cfg.natsSubjectPrefix}.>`];
    await this.events.subscribe({
      durable: LINKS_DURABLE,
      subjects: ALL,
      handler: (e, tx) => this.links(e, tx),
    });
    await this.events.subscribe({ durable: SEARCH_DURABLE, subjects: ALL, handler: (e) => this.search(e) });
    await this.events.subscribe({
      durable: INBOX_DURABLE,
      subjects: ['app.tunako.chat.message.created', 'app.tunako.tasks.task.created'],
      handler: (e, tx) => this.inbox(e, tx),
    });
  }

  /**
   * One item per mentioned user who may see the message, one for a task's assignee (unless they created
   * it). "May see" is asked on the message's CHANNEL, not the message: Chat writes the message's own
   * OpenFGA tuple after its commit, so it may not exist yet when this event arrives; the channel's does.
   */
  async inbox(event: TunakoEvent, tx: PoolClient): Promise<void> {
    const add = (userId: string, reason: 'mention' | 'assigned', actorId: string, urn: string) =>
      tx.query(
        `INSERT INTO inbox_items (user_id, reason, actor_id, object_urn) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING`,
        [userId, reason, actorId, urn],
      );
    if (event.type === 'app.tunako.chat.message.created') {
      const { mentions = [], authorId, messageUrn, channelUrn } = event.data;
      for (const userId of mentions) {
        if (userId !== authorId && (await this.fga.canView(userId, channelUrn)))
          await add(userId, 'mention', authorId, messageUrn);
      }
    } else if (event.type === 'app.tunako.tasks.task.created') {
      const { assigneeId, createdBy, taskUrn } = event.data;
      if (assigneeId && assigneeId !== createdBy) await add(assigneeId, 'assigned', createdBy, taskUrn);
    }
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
    const doc = this.docFor(event);
    if (!doc) return;
    // Waits for the Meilisearch task: a failure throws, the inbox transaction rolls back, redelivery.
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
      case 'app.tunako.tasks.task.created': {
        const d = event.data;
        return {
          id: docId(d.taskUrn),
          urn: d.taskUrn,
          app: 'tasks',
          type: 'task',
          title: d.title,
          state: 'open',
        };
      }
      case 'app.tunako.tasks.task.completed': {
        // A merge: keeps whatever the created event indexed, and still yields a usable document if the
        // created event was never seen.
        const d = event.data;
        return {
          id: docId(d.taskUrn),
          urn: d.taskUrn,
          app: 'tasks',
          type: 'task',
          title: d.title,
          state: 'done',
        };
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
