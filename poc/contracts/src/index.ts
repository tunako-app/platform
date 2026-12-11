import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import type { ChatMessageCreatedData } from './generated/chat-message-created';
import type { DriveFileCreatedData } from './generated/drive-file-created';
import type { DriveFileSharedData } from './generated/drive-file-shared';
import { schemas } from './generated/schemas';
import type { TasksTaskCompletedData } from './generated/tasks-task-completed';
import type { TasksTaskCreatedData } from './generated/tasks-task-created';

export * from './urn';
export type {
  ChatMessageCreatedData,
  DriveFileCreatedData,
  DriveFileSharedData,
  TasksTaskCompletedData,
  TasksTaskCreatedData,
};
export { schemas };

/** Reference an event cites; the hub stores each as an edge. */
export type EventRef = ChatMessageCreatedData['refs'][number];

/** Event type string (CloudEvents `type`) to the TS type of its `data`. */
export interface EventDataByType {
  'app.tunako.chat.message.created': ChatMessageCreatedData;
  'app.tunako.tasks.task.created': TasksTaskCreatedData;
  'app.tunako.tasks.task.completed': TasksTaskCompletedData;
  'app.tunako.drive.file.created': DriveFileCreatedData;
  'app.tunako.drive.file.shared': DriveFileSharedData;
}
export type EventType = keyof EventDataByType;
export const EVENT_TYPES = Object.keys({
  'app.tunako.chat.message.created': 0,
  'app.tunako.tasks.task.created': 0,
  'app.tunako.tasks.task.completed': 0,
  'app.tunako.drive.file.created': 0,
  'app.tunako.drive.file.shared': 0,
} satisfies Record<EventType, 0>) as EventType[];

/** The CloudEvents envelope, generic over the event type. */
export interface TunakoEnvelope<T extends EventType = EventType> {
  specversion: '1.0';
  id: string;
  source: string;
  type: T;
  subject: string;
  time: string;
  datacontenttype: 'application/json';
  tunakoorg: string;
  tunakoactor: string;
  data: EventDataByType[T];
}

/** Discriminated union of every event: narrowing on `type` narrows `data`. */
export type TunakoEvent = { [T in EventType]: TunakoEnvelope<T> }[EventType];

const DATA_SCHEMA_BY_TYPE: Record<EventType, keyof typeof schemas> = {
  'app.tunako.chat.message.created': 'chat-message-created',
  'app.tunako.tasks.task.created': 'tasks-task-created',
  'app.tunako.tasks.task.completed': 'tasks-task-completed',
  'app.tunako.drive.file.created': 'drive-file-created',
  'app.tunako.drive.file.shared': 'drive-file-shared',
};

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
for (const schema of Object.values(schemas)) ajv.addSchema(schema);
const validateEnvelope = ajv.getSchema(schemas.envelope.$id);
if (!validateEnvelope) throw new Error('envelope schema failed to compile');
const validateData = Object.fromEntries(
  EVENT_TYPES.map((t) => {
    const fn = ajv.getSchema(schemas[DATA_SCHEMA_BY_TYPE[t]].$id);
    if (!fn) throw new Error(`schema for ${t} failed to compile`);
    return [t, fn];
  }),
);

export type ValidationResult = { ok: true; event: TunakoEvent } | { ok: false; errors: string[] };

/**
 * Validates a CloudEvents envelope AND its `data` against the schema of its `type`.
 * Never throws: an invalid event comes back as `{ ok: false, errors }` (consumers drop and log it).
 */
export function validateEvent(envelope: unknown): ValidationResult {
  if (!validateEnvelope?.(envelope)) {
    return { ok: false, errors: formatErrors(validateEnvelope?.errors, '') };
  }
  const event = envelope as TunakoEvent;
  const fn = validateData[event.type];
  if (!fn(event.data)) return { ok: false, errors: formatErrors(fn.errors, 'data') };
  return { ok: true, event };
}

/** Same as validateEvent but throws (used on publish: a bad event is a programming error). */
export function assertValidEvent(envelope: unknown): TunakoEvent {
  const r = validateEvent(envelope);
  if (!r.ok) throw new Error(`invalid event: ${r.errors.join('; ')}`);
  return r.event;
}

function formatErrors(
  errors: Array<{ instancePath: string; message?: string }> | null | undefined,
  prefix: string,
): string[] {
  return (errors ?? []).map((e) => `${prefix}${e.instancePath} ${e.message ?? 'is invalid'}`.trim());
}
