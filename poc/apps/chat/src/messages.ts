export interface MessageRow {
  id: string;
  channel_id: string;
  author_id: string;
  text: string;
  thread_of: string | null;
  kind: 'user' | 'system';
  task_urn: string | null;
  refs: string[];
  created_at: Date;
}

/** The Message of `openapi/chat.yaml`. */
export interface MessageDto {
  id: string;
  urn: string;
  channelId: string;
  channelUrn: string;
  authorId: string;
  text: string;
  threadOf: string | null;
  kind: 'user' | 'system';
  taskUrn: string | null;
  refs: string[];
  createdAt: string;
}

export const MESSAGE_COLUMNS = 'id, channel_id, author_id, text, thread_of, kind, task_urn, refs, created_at';

export const messageUrn = (org: string, id: string) => `urn:tunako:${org}:chat:message:${id}`;
export const channelUrn = (org: string, id: string) => `urn:tunako:${org}:chat:channel:${id}`;

export function toDto(org: string, row: MessageRow): MessageDto {
  return {
    id: row.id,
    urn: messageUrn(org, row.id),
    channelId: row.channel_id,
    channelUrn: channelUrn(org, row.channel_id),
    authorId: row.author_id,
    text: row.text,
    threadOf: row.thread_of,
    kind: row.kind,
    taskUrn: row.task_urn,
    refs: row.refs,
    createdAt: row.created_at.toISOString(),
  };
}
