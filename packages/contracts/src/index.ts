import Ajv2020 from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import type { ChatMessageCreatedData } from './generated/chat-message-created.js';
import type { DeletedData } from './generated/deleted.js';
import type { DriveFileCreatedData } from './generated/drive-file-created.js';
import type { DriveFileMovedData } from './generated/drive-file-moved.js';
import type { DriveFileSharedData } from './generated/drive-file-shared.js';
import type { DriveFileUpdatedData } from './generated/drive-file-updated.js';
import type { DriveFolderCreatedData } from './generated/drive-folder-created.js';
import type { IdTeamCreatedData } from './generated/id-team-created.js';
import type { IdTeamMemberAddedData } from './generated/id-team-member-added.js';
import type { IdTeamMemberRemovedData } from './generated/id-team-member-removed.js';
import type { IdUserCreatedData } from './generated/id-user-created.js';
import type { IdUserDisabledData } from './generated/id-user-disabled.js';
import type { IdUserEnabledData } from './generated/id-user-enabled.js';
import type { IdUserUpdatedData } from './generated/id-user-updated.js';
import type { PeopleEmployeeJoinedData } from './generated/people-employee-joined.js';
import type { PeopleEmployeeLeftData } from './generated/people-employee-left.js';
import type { PeopleEmployeeUpdatedData } from './generated/people-employee-updated.js';
import { schemas } from './generated/schemas.js';
import type { TasksTaskCompletedData } from './generated/tasks-task-completed.js';
import type { TasksTaskCreatedData } from './generated/tasks-task-created.js';
import { parseUrn } from './urn.js';

export * from './apps.js';
export * from './urn.js';
export * from './wire.js';
export type {
  ChatMessageCreatedData,
  DeletedData,
  DriveFileCreatedData,
  DriveFileMovedData,
  DriveFileSharedData,
  DriveFileUpdatedData,
  DriveFolderCreatedData,
  IdTeamCreatedData,
  IdTeamMemberAddedData,
  IdTeamMemberRemovedData,
  IdUserCreatedData,
  IdUserDisabledData,
  IdUserEnabledData,
  IdUserUpdatedData,
  PeopleEmployeeJoinedData,
  PeopleEmployeeLeftData,
  PeopleEmployeeUpdatedData,
  TasksTaskCompletedData,
  TasksTaskCreatedData,
};
export { schemas };

// ajv and ajv-formats are CommonJS: under Node ESM their class and function are the module itself,
// which TypeScript only knows as `.default`.
const Ajv = Ajv2020 as unknown as typeof Ajv2020.default;
const addFormats = addFormatsModule as unknown as typeof addFormatsModule.default;

/** Reference an event cites; the hub stores each as an edge. */
export type EventRef = ChatMessageCreatedData['refs'][number];

/** Event type string (CloudEvents `type`) to the TS type of its `data`, for the events with their own schema. */
export interface EventDataByType {
  'app.tunako.chat.message.created': ChatMessageCreatedData;
  'app.tunako.tasks.task.created': TasksTaskCreatedData;
  'app.tunako.tasks.task.completed': TasksTaskCompletedData;
  'app.tunako.drive.file.created': DriveFileCreatedData;
  'app.tunako.drive.file.shared': DriveFileSharedData;
  'app.tunako.id.user.created': IdUserCreatedData;
  'app.tunako.id.user.updated': IdUserUpdatedData;
  'app.tunako.id.user.disabled': IdUserDisabledData;
  'app.tunako.id.user.enabled': IdUserEnabledData;
  'app.tunako.id.team.created': IdTeamCreatedData;
  'app.tunako.id.team.member.added': IdTeamMemberAddedData;
  'app.tunako.id.team.member.removed': IdTeamMemberRemovedData;
  'app.tunako.people.employee.joined': PeopleEmployeeJoinedData;
  'app.tunako.people.employee.updated': PeopleEmployeeUpdatedData;
  'app.tunako.people.employee.left': PeopleEmployeeLeftData;
  'app.tunako.drive.folder.created': DriveFolderCreatedData;
  'app.tunako.drive.file.updated': DriveFileUpdatedData;
  'app.tunako.drive.file.moved': DriveFileMovedData;
}
export type EventType = keyof EventDataByType;
export const EVENT_TYPES = Object.keys({
  'app.tunako.chat.message.created': 0,
  'app.tunako.tasks.task.created': 0,
  'app.tunako.tasks.task.completed': 0,
  'app.tunako.drive.file.created': 0,
  'app.tunako.drive.file.shared': 0,
  'app.tunako.id.user.created': 0,
  'app.tunako.id.user.updated': 0,
  'app.tunako.id.user.disabled': 0,
  'app.tunako.id.user.enabled': 0,
  'app.tunako.id.team.created': 0,
  'app.tunako.id.team.member.added': 0,
  'app.tunako.id.team.member.removed': 0,
  'app.tunako.people.employee.joined': 0,
  'app.tunako.people.employee.updated': 0,
  'app.tunako.people.employee.left': 0,
  'app.tunako.drive.folder.created': 0,
  'app.tunako.drive.file.updated': 0,
  'app.tunako.drive.file.moved': 0,
} satisfies Record<EventType, 0>) as EventType[];

/**
 * The deletion convention: any app announces the deletion of any of its objects with
 * `app.tunako.<app>.<type>.deleted`, the object's URN as `subject` and empty data. It is open (no list of
 * types to extend), so it is a pattern, not a member of {@link EventType}.
 */
export type DeletedEventType = `app.tunako.${string}.${string}.deleted`;

/** The type of the `data` of an event of type `T`. */
export type EventData<T extends EventType | DeletedEventType> = T extends EventType
  ? EventDataByType[T]
  : DeletedData;

/** The CloudEvents envelope, generic over the event type. */
export interface TunakoEnvelope<T extends EventType | DeletedEventType = EventType | DeletedEventType> {
  specversion: '1.0';
  id: string;
  source: string;
  type: T;
  subject: string;
  time: string;
  datacontenttype: 'application/json';
  tunakoorg: string;
  tunakoactor: string;
  data: EventData<T>;
}

/**
 * Discriminated union of every event: narrowing on a literal `type` narrows `data`. A `.deleted` event
 * has no literal type, narrow it with {@link isDeletedEvent}.
 */
export type TunakoEvent =
  | { [T in EventType]: TunakoEnvelope<T> }[EventType]
  | TunakoEnvelope<DeletedEventType>;

export function isDeletedEvent(event: { type: string }): event is TunakoEnvelope<DeletedEventType> {
  return event.type.endsWith('.deleted');
}

/** The type of the deletion event of an object: `urn:tunako:acme:drive:file:f1` gives `app.tunako.drive.file.deleted`. */
export function deletedTypeOf(urn: string): DeletedEventType {
  const p = parseUrn(urn);
  if (!p) throw new Error(`not a URN: ${urn}`);
  return `app.tunako.${p.app}.${p.type}.deleted`;
}

const DATA_SCHEMA_BY_TYPE: Record<EventType, keyof typeof schemas> = {
  'app.tunako.chat.message.created': 'chat-message-created',
  'app.tunako.tasks.task.created': 'tasks-task-created',
  'app.tunako.tasks.task.completed': 'tasks-task-completed',
  'app.tunako.drive.file.created': 'drive-file-created',
  'app.tunako.drive.file.shared': 'drive-file-shared',
  'app.tunako.id.user.created': 'id-user-created',
  'app.tunako.id.user.updated': 'id-user-updated',
  'app.tunako.id.user.disabled': 'id-user-disabled',
  'app.tunako.id.user.enabled': 'id-user-enabled',
  'app.tunako.id.team.created': 'id-team-created',
  'app.tunako.id.team.member.added': 'id-team-member-added',
  'app.tunako.id.team.member.removed': 'id-team-member-removed',
  'app.tunako.people.employee.joined': 'people-employee-joined',
  'app.tunako.people.employee.updated': 'people-employee-updated',
  'app.tunako.people.employee.left': 'people-employee-left',
  'app.tunako.drive.folder.created': 'drive-folder-created',
  'app.tunako.drive.file.updated': 'drive-file-updated',
  'app.tunako.drive.file.moved': 'drive-file-moved',
};

const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
for (const schema of Object.values(schemas)) ajv.addSchema(schema);
const compiled = (name: keyof typeof schemas) => {
  const fn = ajv.getSchema(schemas[name].$id);
  if (!fn) throw new Error(`schema ${name} failed to compile`);
  return fn;
};
const validateEnvelope = compiled('envelope');
const validateDeleted = compiled('deleted');
const validateData = Object.fromEntries(
  EVENT_TYPES.map((t) => [t, compiled(DATA_SCHEMA_BY_TYPE[t])]),
) as Record<EventType, ReturnType<typeof compiled>>;

export type ValidationResult = { ok: true; event: TunakoEvent } | { ok: false; errors: string[] };

/**
 * Validates a CloudEvents envelope AND its `data` against the schema of its `type`. A `.deleted` event
 * must also name, in its type, the app and the type of the URN in its subject.
 * Never throws: an invalid event comes back as `{ ok: false, errors }` (consumers drop and log it).
 */
export function validateEvent(envelope: unknown): ValidationResult {
  if (!validateEnvelope(envelope)) return { ok: false, errors: formatErrors(validateEnvelope.errors, '') };
  const event = envelope as TunakoEvent;
  if (isDeletedEvent(event)) {
    if (!validateDeleted(event.data))
      return { ok: false, errors: formatErrors(validateDeleted.errors, 'data') };
    if (deletedTypeOf(event.subject) !== event.type) {
      return { ok: false, errors: [`type ${event.type} does not match subject ${event.subject}`] };
    }
    return { ok: true, event };
  }
  const fn = validateData[event.type as EventType];
  if (!fn) return { ok: false, errors: [`unknown event type ${event.type}`] };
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
