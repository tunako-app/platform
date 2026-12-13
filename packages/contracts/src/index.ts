import Ajv2020 from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';
import type { BackupReportedData } from './generated/backup-reported.js';
import type { ChatCallEndedData } from './generated/chat-call-ended.js';
import type { ChatChannelArchivedData } from './generated/chat-channel-archived.js';
import type { ChatChannelCreatedData } from './generated/chat-channel-created.js';
import type { ChatConversationNotifiedData } from './generated/chat-conversation-notified.js';
import type { ChatMessageCreatedData } from './generated/chat-message-created.js';
import type { CrmAccountChangedData } from './generated/crm-account-changed.js';
import type { CrmOpportunityClosedData } from './generated/crm-opportunity-closed.js';
import type { DeletedData } from './generated/deleted.js';
import type { DevicesEquipmentReturnedData } from './generated/devices-equipment-returned.js';
import type { DocsCommentCreatedData } from './generated/docs-comment-created.js';
import type { DocsDocumentCreatedData } from './generated/docs-document-created.js';
import type { DriveFileCreatedData } from './generated/drive-file-created.js';
import type { DriveFileMovedData } from './generated/drive-file-moved.js';
import type { DriveFileQuarantinedData } from './generated/drive-file-quarantined.js';
import type { DriveFileSharedData } from './generated/drive-file-shared.js';
import type { DriveFileTextExtractedData } from './generated/drive-file-text-extracted.js';
import type { DriveFileUpdatedData } from './generated/drive-file-updated.js';
import type { DriveFileVersionAddedData } from './generated/drive-file-version-added.js';
import type { DriveFolderArchiveData } from './generated/drive-folder-archive.js';
import type { DriveFolderCreatedData } from './generated/drive-folder-created.js';
import type { DriveItemTrashData } from './generated/drive-item-trash.js';
import type { DriveLinkCreatedData } from './generated/drive-link-created.js';
import type { ExpensesReceiptRequestedData } from './generated/expenses-receipt-requested.js';
import type { ExpensesReportDecidedData } from './generated/expenses-report-decided.js';
import type { ExpensesReportReimbursedData } from './generated/expenses-report-reimbursed.js';
import type { ExpensesReportSubmittedData } from './generated/expenses-report-submitted.js';
import type { IdSecurityNoticeData } from './generated/id-security-notice.js';
import type { IdSessionRevokedData } from './generated/id-session-revoked.js';
import type { IdTeamAppRolesChangedData } from './generated/id-team-app-roles-changed.js';
import type { IdTeamCreatedData } from './generated/id-team-created.js';
import type { IdTeamMemberAddedData } from './generated/id-team-member-added.js';
import type { IdTeamMemberRemovedData } from './generated/id-team-member-removed.js';
import type { IdTeamUpdatedData } from './generated/id-team-updated.js';
import type { IdUserCompromisedData } from './generated/id-user-compromised.js';
import type { IdUserCreatedData } from './generated/id-user-created.js';
import type { IdUserDisabledData } from './generated/id-user-disabled.js';
import type { IdUserEnabledData } from './generated/id-user-enabled.js';
import type { IdUserUpdatedData } from './generated/id-user-updated.js';
import type { LifecycleReportedData } from './generated/lifecycle-reported.js';
import type { MailBookingCreatedData } from './generated/mail-booking-created.js';
import type { MailEventChangedData } from './generated/mail-event-changed.js';
import type { MailMailboxProvisionedData } from './generated/mail-mailbox-provisioned.js';
import type { NotesCommentCreatedData } from './generated/notes-comment-created.js';
import type { NotesPageCreatedData } from './generated/notes-page-created.js';
import type { NotesPageTrashData } from './generated/notes-page-trash.js';
import type { NotesPageUpdatedData } from './generated/notes-page-updated.js';
import type { NotesSpaceCreatedData } from './generated/notes-space-created.js';
import type { NotesSpacePermissionsChangedData } from './generated/notes-space-permissions-changed.js';
import type { PeopleEmployeeJoinedData } from './generated/people-employee-joined.js';
import type { PeopleEmployeeLeftData } from './generated/people-employee-left.js';
import type { PeopleEmployeeTeamChangedData } from './generated/people-employee-team-changed.js';
import type { PeopleEmployeeUpdatedData } from './generated/people-employee-updated.js';
import type { PeopleLeaveData } from './generated/people-leave.js';
import type { PeopleTeamCreatedData } from './generated/people-team-created.js';
import type { PeopleTeamUpdatedData } from './generated/people-team-updated.js';
import type { PrivacyReportedData } from './generated/privacy-reported.js';
import type { PrivacyRequestedData } from './generated/privacy-requested.js';
import { schemas } from './generated/schemas.js';
import type { SignRequestClosedData } from './generated/sign-request-closed.js';
import type { SignRequestCompletedData } from './generated/sign-request-completed.js';
import type { SignRequestSentData } from './generated/sign-request-sent.js';
import type { TasksHandoverCompletedData } from './generated/tasks-handover-completed.js';
import type { TasksProjectCreatedData } from './generated/tasks-project-created.js';
import type { TasksProjectMembersChangedData } from './generated/tasks-project-members-changed.js';
import type { TasksTaskAssignedData } from './generated/tasks-task-assigned.js';
import type { TasksTaskCompletedData } from './generated/tasks-task-completed.js';
import type { TasksTaskCreatedData } from './generated/tasks-task-created.js';
import type { TasksTaskDueChangedData } from './generated/tasks-task-due-changed.js';
import type { TasksTaskRemindedData } from './generated/tasks-task-reminded.js';
import type { TasksTaskUpdatedData } from './generated/tasks-task-updated.js';
import type { VaultRotationRequestedData } from './generated/vault-rotation-requested.js';
import type { VaultSecretRotatedData } from './generated/vault-secret-rotated.js';
import { parseUrn } from './urn.js';

export * from './apps.js';
export * from './urn.js';
export * from './wire.js';
export type {
  BackupReportedData,
  ChatCallEndedData,
  ChatChannelArchivedData,
  ChatChannelCreatedData,
  ChatConversationNotifiedData,
  ChatMessageCreatedData,
  CrmAccountChangedData,
  CrmOpportunityClosedData,
  DeletedData,
  DevicesEquipmentReturnedData,
  DocsCommentCreatedData,
  DocsDocumentCreatedData,
  DriveFileCreatedData,
  DriveFileMovedData,
  DriveFileQuarantinedData,
  DriveFileSharedData,
  DriveFileTextExtractedData,
  DriveFileUpdatedData,
  DriveFileVersionAddedData,
  DriveFolderArchiveData,
  DriveFolderCreatedData,
  DriveItemTrashData,
  DriveLinkCreatedData,
  ExpensesReceiptRequestedData,
  ExpensesReportDecidedData,
  ExpensesReportReimbursedData,
  ExpensesReportSubmittedData,
  IdSecurityNoticeData,
  IdSessionRevokedData,
  IdTeamAppRolesChangedData,
  IdTeamCreatedData,
  IdTeamMemberAddedData,
  IdTeamMemberRemovedData,
  IdTeamUpdatedData,
  IdUserCompromisedData,
  IdUserCreatedData,
  IdUserDisabledData,
  IdUserEnabledData,
  IdUserUpdatedData,
  LifecycleReportedData,
  MailBookingCreatedData,
  MailEventChangedData,
  MailMailboxProvisionedData,
  NotesCommentCreatedData,
  NotesPageCreatedData,
  NotesPageTrashData,
  NotesPageUpdatedData,
  NotesSpaceCreatedData,
  NotesSpacePermissionsChangedData,
  PeopleEmployeeJoinedData,
  PeopleEmployeeLeftData,
  PeopleEmployeeTeamChangedData,
  PeopleEmployeeUpdatedData,
  PeopleLeaveData,
  PeopleTeamCreatedData,
  PeopleTeamUpdatedData,
  PrivacyReportedData,
  PrivacyRequestedData,
  SignRequestClosedData,
  SignRequestCompletedData,
  SignRequestSentData,
  TasksHandoverCompletedData,
  TasksProjectCreatedData,
  TasksProjectMembersChangedData,
  TasksTaskAssignedData,
  TasksTaskCompletedData,
  TasksTaskCreatedData,
  TasksTaskDueChangedData,
  TasksTaskRemindedData,
  TasksTaskUpdatedData,
  VaultRotationRequestedData,
  VaultSecretRotatedData,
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
  'app.tunako.id.team.updated': IdTeamUpdatedData;
  'app.tunako.people.team.created': PeopleTeamCreatedData;
  'app.tunako.people.team.updated': PeopleTeamUpdatedData;
  'app.tunako.people.employee.team.changed': PeopleEmployeeTeamChangedData;
  'app.tunako.people.leave.approved': PeopleLeaveData;
  'app.tunako.people.leave.refused': PeopleLeaveData;
  'app.tunako.people.leave.cancelled': PeopleLeaveData;
  'app.tunako.id.lifecycle.reported': LifecycleReportedData;
  'app.tunako.drive.lifecycle.reported': LifecycleReportedData;
  'app.tunako.drive.file.version.added': DriveFileVersionAddedData;
  'app.tunako.drive.file.trashed': DriveItemTrashData;
  'app.tunako.drive.file.restored': DriveItemTrashData;
  'app.tunako.drive.folder.trashed': DriveItemTrashData;
  'app.tunako.drive.folder.restored': DriveItemTrashData;
  'app.tunako.drive.link.created': DriveLinkCreatedData;
  'app.tunako.drive.file.text.extracted': DriveFileTextExtractedData;
  'app.tunako.id.security.notice': IdSecurityNoticeData;
  'app.tunako.id.user.compromised': IdUserCompromisedData;
  'app.tunako.id.session.revoked': IdSessionRevokedData;
  'app.tunako.id.team.approles.changed': IdTeamAppRolesChangedData;
  'app.tunako.vault.rotation.requested': VaultRotationRequestedData;
  'app.tunako.vault.secret.rotated': VaultSecretRotatedData;
  'app.tunako.devices.equipment.returned': DevicesEquipmentReturnedData;
  'app.tunako.drive.file.quarantined': DriveFileQuarantinedData;
  'app.tunako.drive.folder.archived': DriveFolderArchiveData;
  'app.tunako.drive.folder.unarchived': DriveFolderArchiveData;
  'app.tunako.drive.backup.reported': BackupReportedData;
  'app.tunako.home.privacy.requested': PrivacyRequestedData;
  'app.tunako.id.privacy.reported': PrivacyReportedData;
  'app.tunako.people.privacy.reported': PrivacyReportedData;
  'app.tunako.drive.privacy.reported': PrivacyReportedData;
  'app.tunako.chat.channel.created': ChatChannelCreatedData;
  'app.tunako.chat.channel.archived': ChatChannelArchivedData;
  'app.tunako.chat.call.ended': ChatCallEndedData;
  'app.tunako.chat.conversation.notified': ChatConversationNotifiedData;
  'app.tunako.chat.lifecycle.reported': LifecycleReportedData;
  'app.tunako.mail.mailbox.provisioned': MailMailboxProvisionedData;
  'app.tunako.mail.event.created': MailEventChangedData;
  'app.tunako.mail.event.updated': MailEventChangedData;
  'app.tunako.mail.event.cancelled': MailEventChangedData;
  'app.tunako.mail.booking.created': MailBookingCreatedData;
  'app.tunako.mail.lifecycle.reported': LifecycleReportedData;
  'app.tunako.notes.page.created': NotesPageCreatedData;
  'app.tunako.notes.page.updated': NotesPageUpdatedData;
  'app.tunako.notes.page.trashed': NotesPageTrashData;
  'app.tunako.notes.page.restored': NotesPageTrashData;
  'app.tunako.notes.comment.created': NotesCommentCreatedData;
  'app.tunako.notes.space.created': NotesSpaceCreatedData;
  'app.tunako.notes.space.permissions.changed': NotesSpacePermissionsChangedData;
  'app.tunako.notes.lifecycle.reported': LifecycleReportedData;
  'app.tunako.tasks.task.assigned': TasksTaskAssignedData;
  'app.tunako.tasks.task.due.changed': TasksTaskDueChangedData;
  'app.tunako.tasks.task.updated': TasksTaskUpdatedData;
  'app.tunako.tasks.task.reminded': TasksTaskRemindedData;
  'app.tunako.tasks.handover.completed': TasksHandoverCompletedData;
  'app.tunako.tasks.project.created': TasksProjectCreatedData;
  'app.tunako.tasks.project.members.changed': TasksProjectMembersChangedData;
  'app.tunako.tasks.lifecycle.reported': LifecycleReportedData;
  'app.tunako.crm.account.created': CrmAccountChangedData;
  'app.tunako.crm.account.updated': CrmAccountChangedData;
  'app.tunako.crm.opportunity.won': CrmOpportunityClosedData;
  'app.tunako.crm.opportunity.lost': CrmOpportunityClosedData;
  'app.tunako.crm.lifecycle.reported': LifecycleReportedData;
  'app.tunako.docs.document.created': DocsDocumentCreatedData;
  'app.tunako.docs.comment.created': DocsCommentCreatedData;
  'app.tunako.docs.lifecycle.reported': LifecycleReportedData;
  'app.tunako.sign.request.sent': SignRequestSentData;
  'app.tunako.sign.request.completed': SignRequestCompletedData;
  'app.tunako.sign.request.refused': SignRequestClosedData;
  'app.tunako.sign.request.cancelled': SignRequestClosedData;
  'app.tunako.sign.request.expired': SignRequestClosedData;
  'app.tunako.expenses.report.submitted': ExpensesReportSubmittedData;
  'app.tunako.expenses.report.approved': ExpensesReportDecidedData;
  'app.tunako.expenses.report.refused': ExpensesReportDecidedData;
  'app.tunako.expenses.report.changes.requested': ExpensesReportDecidedData;
  'app.tunako.expenses.report.reimbursed': ExpensesReportReimbursedData;
  'app.tunako.expenses.receipt.requested': ExpensesReceiptRequestedData;
  'app.tunako.expenses.lifecycle.reported': LifecycleReportedData;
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
  'app.tunako.id.team.updated': 0,
  'app.tunako.people.team.created': 0,
  'app.tunako.people.team.updated': 0,
  'app.tunako.people.employee.team.changed': 0,
  'app.tunako.people.leave.approved': 0,
  'app.tunako.people.leave.refused': 0,
  'app.tunako.people.leave.cancelled': 0,
  'app.tunako.id.lifecycle.reported': 0,
  'app.tunako.drive.lifecycle.reported': 0,
  'app.tunako.drive.file.version.added': 0,
  'app.tunako.drive.file.trashed': 0,
  'app.tunako.drive.file.restored': 0,
  'app.tunako.drive.folder.trashed': 0,
  'app.tunako.drive.folder.restored': 0,
  'app.tunako.drive.link.created': 0,
  'app.tunako.drive.file.text.extracted': 0,
  'app.tunako.id.security.notice': 0,
  'app.tunako.id.user.compromised': 0,
  'app.tunako.id.session.revoked': 0,
  'app.tunako.id.team.approles.changed': 0,
  'app.tunako.vault.rotation.requested': 0,
  'app.tunako.vault.secret.rotated': 0,
  'app.tunako.devices.equipment.returned': 0,
  'app.tunako.drive.file.quarantined': 0,
  'app.tunako.drive.folder.archived': 0,
  'app.tunako.drive.folder.unarchived': 0,
  'app.tunako.drive.backup.reported': 0,
  'app.tunako.home.privacy.requested': 0,
  'app.tunako.id.privacy.reported': 0,
  'app.tunako.people.privacy.reported': 0,
  'app.tunako.drive.privacy.reported': 0,
  'app.tunako.chat.channel.created': 0,
  'app.tunako.chat.channel.archived': 0,
  'app.tunako.chat.call.ended': 0,
  'app.tunako.chat.conversation.notified': 0,
  'app.tunako.chat.lifecycle.reported': 0,
  'app.tunako.mail.mailbox.provisioned': 0,
  'app.tunako.mail.event.created': 0,
  'app.tunako.mail.event.updated': 0,
  'app.tunako.mail.event.cancelled': 0,
  'app.tunako.mail.booking.created': 0,
  'app.tunako.mail.lifecycle.reported': 0,
  'app.tunako.notes.page.created': 0,
  'app.tunako.notes.page.updated': 0,
  'app.tunako.notes.page.trashed': 0,
  'app.tunako.notes.page.restored': 0,
  'app.tunako.notes.comment.created': 0,
  'app.tunako.notes.space.created': 0,
  'app.tunako.notes.space.permissions.changed': 0,
  'app.tunako.notes.lifecycle.reported': 0,
  'app.tunako.tasks.task.assigned': 0,
  'app.tunako.tasks.task.due.changed': 0,
  'app.tunako.tasks.task.updated': 0,
  'app.tunako.tasks.task.reminded': 0,
  'app.tunako.tasks.handover.completed': 0,
  'app.tunako.tasks.project.created': 0,
  'app.tunako.tasks.project.members.changed': 0,
  'app.tunako.tasks.lifecycle.reported': 0,
  'app.tunako.crm.account.created': 0,
  'app.tunako.crm.account.updated': 0,
  'app.tunako.crm.opportunity.won': 0,
  'app.tunako.crm.opportunity.lost': 0,
  'app.tunako.crm.lifecycle.reported': 0,
  'app.tunako.docs.document.created': 0,
  'app.tunako.docs.comment.created': 0,
  'app.tunako.docs.lifecycle.reported': 0,
  'app.tunako.sign.request.sent': 0,
  'app.tunako.sign.request.completed': 0,
  'app.tunako.sign.request.refused': 0,
  'app.tunako.sign.request.cancelled': 0,
  'app.tunako.sign.request.expired': 0,
  'app.tunako.expenses.report.submitted': 0,
  'app.tunako.expenses.report.approved': 0,
  'app.tunako.expenses.report.refused': 0,
  'app.tunako.expenses.report.changes.requested': 0,
  'app.tunako.expenses.report.reimbursed': 0,
  'app.tunako.expenses.receipt.requested': 0,
  'app.tunako.expenses.lifecycle.reported': 0,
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
  'app.tunako.id.team.updated': 'id-team-updated',
  'app.tunako.people.team.created': 'people-team-created',
  'app.tunako.people.team.updated': 'people-team-updated',
  'app.tunako.people.employee.team.changed': 'people-employee-team-changed',
  'app.tunako.people.leave.approved': 'people-leave',
  'app.tunako.people.leave.refused': 'people-leave',
  'app.tunako.people.leave.cancelled': 'people-leave',
  'app.tunako.id.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.drive.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.drive.file.version.added': 'drive-file-version-added',
  'app.tunako.drive.file.trashed': 'drive-item-trash',
  'app.tunako.drive.file.restored': 'drive-item-trash',
  'app.tunako.drive.folder.trashed': 'drive-item-trash',
  'app.tunako.drive.folder.restored': 'drive-item-trash',
  'app.tunako.drive.link.created': 'drive-link-created',
  'app.tunako.drive.file.text.extracted': 'drive-file-text-extracted',
  'app.tunako.id.security.notice': 'id-security-notice',
  'app.tunako.id.user.compromised': 'id-user-compromised',
  'app.tunako.id.session.revoked': 'id-session-revoked',
  'app.tunako.id.team.approles.changed': 'id-team-app-roles-changed',
  'app.tunako.vault.rotation.requested': 'vault-rotation-requested',
  'app.tunako.vault.secret.rotated': 'vault-secret-rotated',
  'app.tunako.devices.equipment.returned': 'devices-equipment-returned',
  'app.tunako.drive.file.quarantined': 'drive-file-quarantined',
  'app.tunako.drive.folder.archived': 'drive-folder-archive',
  'app.tunako.drive.folder.unarchived': 'drive-folder-archive',
  'app.tunako.drive.backup.reported': 'backup-reported',
  'app.tunako.home.privacy.requested': 'privacy-requested',
  'app.tunako.id.privacy.reported': 'privacy-reported',
  'app.tunako.people.privacy.reported': 'privacy-reported',
  'app.tunako.drive.privacy.reported': 'privacy-reported',
  'app.tunako.chat.channel.created': 'chat-channel-created',
  'app.tunako.chat.channel.archived': 'chat-channel-archived',
  'app.tunako.chat.call.ended': 'chat-call-ended',
  'app.tunako.chat.conversation.notified': 'chat-conversation-notified',
  'app.tunako.chat.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.mail.mailbox.provisioned': 'mail-mailbox-provisioned',
  'app.tunako.mail.event.created': 'mail-event-changed',
  'app.tunako.mail.event.updated': 'mail-event-changed',
  'app.tunako.mail.event.cancelled': 'mail-event-changed',
  'app.tunako.mail.booking.created': 'mail-booking-created',
  'app.tunako.mail.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.notes.page.created': 'notes-page-created',
  'app.tunako.notes.page.updated': 'notes-page-updated',
  'app.tunako.notes.page.trashed': 'notes-page-trash',
  'app.tunako.notes.page.restored': 'notes-page-trash',
  'app.tunako.notes.comment.created': 'notes-comment-created',
  'app.tunako.notes.space.created': 'notes-space-created',
  'app.tunako.notes.space.permissions.changed': 'notes-space-permissions-changed',
  'app.tunako.notes.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.tasks.task.assigned': 'tasks-task-assigned',
  'app.tunako.tasks.task.due.changed': 'tasks-task-due-changed',
  'app.tunako.tasks.task.updated': 'tasks-task-updated',
  'app.tunako.tasks.task.reminded': 'tasks-task-reminded',
  'app.tunako.tasks.handover.completed': 'tasks-handover-completed',
  'app.tunako.tasks.project.created': 'tasks-project-created',
  'app.tunako.tasks.project.members.changed': 'tasks-project-members-changed',
  'app.tunako.tasks.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.crm.account.created': 'crm-account-changed',
  'app.tunako.crm.account.updated': 'crm-account-changed',
  'app.tunako.crm.opportunity.won': 'crm-opportunity-closed',
  'app.tunako.crm.opportunity.lost': 'crm-opportunity-closed',
  'app.tunako.crm.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.docs.document.created': 'docs-document-created',
  'app.tunako.docs.comment.created': 'docs-comment-created',
  'app.tunako.docs.lifecycle.reported': 'lifecycle-reported',
  'app.tunako.sign.request.sent': 'sign-request-sent',
  'app.tunako.sign.request.completed': 'sign-request-completed',
  'app.tunako.sign.request.refused': 'sign-request-closed',
  'app.tunako.sign.request.cancelled': 'sign-request-closed',
  'app.tunako.sign.request.expired': 'sign-request-closed',
  'app.tunako.expenses.report.submitted': 'expenses-report-submitted',
  'app.tunako.expenses.report.approved': 'expenses-report-decided',
  'app.tunako.expenses.report.refused': 'expenses-report-decided',
  'app.tunako.expenses.report.changes.requested': 'expenses-report-decided',
  'app.tunako.expenses.report.reimbursed': 'expenses-report-reimbursed',
  'app.tunako.expenses.receipt.requested': 'expenses-receipt-requested',
  'app.tunako.expenses.lifecycle.reported': 'lifecycle-reported',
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
