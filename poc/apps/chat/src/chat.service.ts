import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  type AuthUser,
  Db,
  Events,
  extractMentions,
  extractUrns,
  Fga,
  Outbox,
  parseUrn,
  TUNAKO_CONFIG,
  type TunakoConfig,
  type TunakoEvent,
} from '@tunako-poc/server';
import type { PoolClient } from 'pg';
import { channelUrn, MESSAGE_COLUMNS, type MessageDto, type MessageRow, messageUrn, toDto } from './messages';

export const MAX_TEXT = 4000;
/** Newest messages returned per channel (the POC has no paging: written down as a shortcut). */
const PAGE = 200;

export interface ChannelDto {
  id: string;
  urn: string;
  name: string;
}

@Injectable()
export class ChatService implements OnModuleInit {
  private readonly log = new Logger('ChatService');

  constructor(
    private readonly db: Db,
    private readonly fga: Fga,
    private readonly outbox: Outbox,
    private readonly events: Events,
    @Inject(TUNAKO_CONFIG) private readonly cfg: TunakoConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.events.subscribe({
      durable: 'chat-task-completed',
      subjects: ['app.tunako.tasks.task.completed'],
      handler: (event, tx) => this.onTaskCompleted(event, tx),
    });
  }

  /** Channels the user is a member of, per OpenFGA (`member` on `channel:<id>`). */
  async listChannels(user: AuthUser): Promise<ChannelDto[]> {
    const ids = await this.fga.listObjects(`user:${user.id}`, 'member', 'channel');
    if (ids.length === 0) return [];
    const { rows } = await this.db.query<{ id: string; name: string }>(
      'SELECT id, name FROM channels WHERE id = ANY($1) ORDER BY (id <> $2), created_at, id',
      [ids, 'general'],
    );
    return rows.map((r) => ({ id: r.id, urn: channelUrn(this.cfg.org, r.id), name: r.name }));
  }

  /** 403 unless the user is a member. Checked BEFORE existence: a non-member learns nothing. */
  private async assertMember(user: AuthUser, channelId: string): Promise<void> {
    if (!(await this.fga.check(`user:${user.id}`, 'member', `channel:${channelId}`))) {
      throw new ForbiddenException('not a member of this channel');
    }
  }

  private async assertChannelExists(channelId: string): Promise<void> {
    const { rowCount } = await this.db.query('SELECT 1 FROM channels WHERE id = $1', [channelId]);
    if (!rowCount) throw new NotFoundException('unknown channel');
  }

  async listMessages(user: AuthUser, channelId: string): Promise<MessageDto[]> {
    await this.assertMember(user, channelId);
    await this.assertChannelExists(channelId);
    const { rows } = await this.db.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM (
         SELECT ${MESSAGE_COLUMNS} FROM messages WHERE channel_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2
       ) recent ORDER BY created_at, id`,
      [channelId, PAGE],
    );
    return rows.map((r) => toDto(this.cfg.org, r));
  }

  /** One message by id (what `/r/<message urn>` needs to find its channel). 403 unless a member of its channel. */
  async getMessage(user: AuthUser, id: string): Promise<MessageDto> {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException('unknown message');
    const { rows } = await this.db.query<MessageRow>(
      `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = $1`,
      [id],
    );
    if (rows.length === 0) throw new NotFoundException('unknown message');
    await this.assertMember(user, rows[0].channel_id);
    return toDto(this.cfg.org, rows[0]);
  }

  async postMessage(user: AuthUser, channelId: string, rawText: unknown): Promise<MessageDto> {
    await this.assertMember(user, channelId);
    await this.assertChannelExists(channelId);
    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      throw new BadRequestException('text is required');
    }
    if (rawText.length > MAX_TEXT)
      throw new BadRequestException(`text is longer than ${MAX_TEXT} characters`);
    const text = rawText.trim();
    const id = randomUUID();
    const urn = messageUrn(this.cfg.org, id);
    const refs = extractUrns(text, { org: this.cfg.org, apps: this.cfg.appUrls }).filter((u) => u !== urn);

    // The row and its event commit together (outbox); the tuple follows the commit.
    const row = await this.db.tx(async (c) => {
      const { rows } = await c.query<MessageRow>(
        `INSERT INTO messages (id, channel_id, author_id, text, refs) VALUES ($1, $2, $3, $4, $5)
         RETURNING ${MESSAGE_COLUMNS}`,
        [id, channelId, user.id, text, JSON.stringify(refs)],
      );
      await this.outbox.add(
        c,
        'app.tunako.chat.message.created',
        urn,
        {
          messageUrn: urn,
          channelUrn: channelUrn(this.cfg.org, channelId),
          authorId: user.id,
          text,
          mentions: extractMentions(text),
          refs: refs.map((r) => ({ urn: r, rel: 'mentions' as const })),
        },
        user.id,
      );
      return rows[0];
    });
    await this.writeMessageTuple(channelId, id);
    return toDto(this.cfg.org, row);
  }

  /**
   * `channel:<cid> channel message:<id>`: what makes the message viewable by the channel's members.
   * Written after the commit. A failure here leaves the message without its tuple (invisible to search
   * and links, still readable in its channel): logged, not surfaced, written down as a POC shortcut.
   */
  private async writeMessageTuple(channelId: string, messageId: string): Promise<void> {
    try {
      await this.fga.write([
        { user: `channel:${channelId}`, relation: 'channel', object: `message:${messageId}` },
      ]);
    } catch (err) {
      this.log.error(
        `message ${messageId} saved but its OpenFGA tuple was not written: ${(err as Error).message}`,
      );
    }
  }

  /**
   * `app.tunako.tasks.task.completed`: when the task's `sourceUrn` is a message of this organization,
   * post a system message in the same channel, under that message. Anything else is ignored. Runs in the
   * kit's inbox transaction, so the row, its `message.created` event and the dedupe record commit together
   * and a redelivery of the same event id never reaches here a second time.
   */
  async onTaskCompleted(event: TunakoEvent, tx: PoolClient): Promise<void> {
    if (event.type !== 'app.tunako.tasks.task.completed') return;
    const { sourceUrn, taskUrn, completedBy } = event.data;
    const p = sourceUrn ? parseUrn(sourceUrn) : null;
    if (!sourceUrn || !p || p.org !== this.cfg.org || p.app !== 'chat' || p.type !== 'message') return;
    if (!/^[0-9a-f-]{36}$/.test(p.id)) return;
    const src = await tx.query<{ channel_id: string }>('SELECT channel_id FROM messages WHERE id = $1', [
      p.id,
    ]);
    if (src.rowCount === 0) {
      this.log.warn(`task ${taskUrn} completed, but ${sourceUrn} is not a known message: ignored`);
      return;
    }
    const channelId = src.rows[0].channel_id;
    const id = randomUUID();
    const urn = messageUrn(this.cfg.org, id);
    const ins = await tx.query(
      `INSERT INTO messages (id, channel_id, author_id, text, thread_of, kind, task_urn, refs)
       VALUES ($1, $2, $3, 'completed a task', $4, 'system', $5, $6)
       ON CONFLICT DO NOTHING`,
      [id, channelId, completedBy, sourceUrn, taskUrn, JSON.stringify([taskUrn])],
    );
    if (ins.rowCount === 0) return; // already posted for this (message, task)
    await this.outbox.add(
      tx,
      'app.tunako.chat.message.created',
      urn,
      {
        messageUrn: urn,
        channelUrn: channelUrn(this.cfg.org, channelId),
        authorId: completedBy,
        text: 'completed a task',
        threadOf: sourceUrn,
        refs: [{ urn: taskUrn, rel: 'mentions' }],
      },
      completedBy,
    );
    // The kit offers no after-commit hook for a handler, so the tuple is written last inside the
    // transaction: a failure rolls the row back and the event is redelivered.
    await this.fga.write([{ user: `channel:${channelId}`, relation: 'channel', object: `message:${id}` }]);
  }
}
