import { randomUUID } from 'node:crypto';
import type { DeletedEventType, EventData, EventType, TunakoEnvelope } from '@tunako/contracts';

export interface BuildEventInput<T extends EventType | DeletedEventType> {
  org: string;
  /** Emitting app (`chat`...), becomes `source`. */
  app: string;
  type: T;
  /** URN of the object the event is about. */
  subject: string;
  /** User id, or `system`. */
  actor: string;
  data: EventData<T>;
  /** Defaults to a fresh UUID; tests pin it. */
  id?: string;
  time?: Date;
}

/** Builds a CloudEvents 1.0 envelope. It does not validate: the outbox and the consumer do. */
export function buildEvent<T extends EventType | DeletedEventType>(
  input: BuildEventInput<T>,
): TunakoEnvelope<T> {
  return {
    specversion: '1.0',
    id: input.id ?? randomUUID(),
    source: `urn:tunako:${input.org}:${input.app}`,
    type: input.type,
    subject: input.subject,
    time: (input.time ?? new Date()).toISOString(),
    datacontenttype: 'application/json',
    tunakoorg: input.org,
    tunakoactor: input.actor,
    data: input.data,
  };
}

/** `app.tunako.chat.message.created` -> `tunako.chat.message.created` (the JetStream subject). */
export function subjectForType(type: string, prefix = 'tunako'): string {
  return `${prefix}.${type.replace(/^app\.tunako\./, '')}`;
}
