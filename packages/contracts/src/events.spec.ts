import { describe, expect, it } from 'vitest';
import { assertValidEvent, deletedTypeOf, isDeletedEvent, validateEvent } from './index.js';

const TASK = 'urn:tunako:acme:tasks:task:t1';
const MSG = 'urn:tunako:acme:chat:message:m1';
const FILE = 'urn:tunako:acme:drive:file:f1';
const CH = 'urn:tunako:acme:chat:channel:general';

const envelope = (type: string, subject: string, data: Record<string, unknown>) => ({
  specversion: '1.0',
  id: '0b7c2f1e-5d4a-4c1e-9a55-1f6f0c8f3a10',
  source: 'urn:tunako:acme:tasks',
  type,
  subject,
  time: '2026-01-01T10:00:00.000Z',
  datacontenttype: 'application/json',
  tunakoorg: 'acme',
  tunakoactor: 'alice',
  data,
});

const completed = () =>
  envelope('app.tunako.tasks.task.completed', TASK, {
    taskUrn: TASK,
    title: 'Write the brief',
    completedBy: 'alice',
    sourceUrn: MSG,
    refs: [{ urn: MSG, rel: 'source' }],
  });

describe('event validation', () => {
  it('accepts one event of each type', () => {
    const events = [
      envelope('app.tunako.chat.message.created', MSG, {
        messageUrn: MSG,
        channelUrn: CH,
        authorId: 'alice',
        text: 'hi',
        refs: [],
      }),
      envelope('app.tunako.tasks.task.created', TASK, {
        taskUrn: TASK,
        title: 't',
        createdBy: 'alice',
        sourceUrn: MSG,
        refs: [{ urn: MSG, rel: 'source' }],
      }),
      completed(),
      envelope('app.tunako.drive.file.created', FILE, {
        fileUrn: FILE,
        name: 'a.txt',
        ownerId: 'alice',
        mimeType: 'text/plain',
        size: 3,
        textContent: 'abc',
        refs: [],
      }),
      envelope('app.tunako.drive.file.shared', FILE, { fileUrn: FILE, userId: 'bob', refs: [] }),
    ];
    for (const e of events) expect(validateEvent(e)).toMatchObject({ ok: true });
  });

  it('rejects a bad envelope field', () => {
    expect(validateEvent({ ...completed(), specversion: '0.3' }).ok).toBe(false);
    expect(validateEvent({ ...completed(), id: 'not-a-uuid' }).ok).toBe(false);
    expect(validateEvent({ ...completed(), type: 'tasks.completed' }).ok).toBe(false);
    const { tunakoactor, ...noActor } = completed();
    expect(validateEvent(noActor).ok).toBe(false);
  });

  it('rejects a well-formed type that has no schema and is not a deletion', () => {
    const r = validateEvent({ ...completed(), type: 'app.tunako.chat.message.edited' });
    expect(r).toEqual({ ok: false, errors: ['unknown event type app.tunako.chat.message.edited'] });
  });

  it('rejects data that does not match the schema of its type', () => {
    const e = completed();
    const missing = validateEvent({ ...e, data: { taskUrn: TASK, title: 'x', refs: [] } });
    expect(missing).toMatchObject({ ok: false });
    if (!missing.ok) expect(missing.errors.join(' ')).toMatch(/completedBy/);
    expect(validateEvent({ ...e, data: { ...e.data, refs: [{ urn: MSG, rel: 'friend' }] } }).ok).toBe(false);
    expect(validateEvent({ ...e, data: { ...e.data, extra: 1 } }).ok).toBe(false);
  });

  it('rejects non-objects without throwing', () => {
    for (const junk of [null, undefined, 'x', 42, []]) expect(validateEvent(junk).ok).toBe(false);
  });

  it('assertValidEvent throws on a bad event', () => {
    expect(() => assertValidEvent({})).toThrow(/invalid event/);
  });
});

const USER = 'urn:tunako:acme:id:user:alice';
const TEAM = 'urn:tunako:acme:id:team:t1';
const EMP = 'urn:tunako:acme:people:employee:e1';
const FOLDER = 'urn:tunako:acme:drive:folder:d1';

describe('phase 1 events', () => {
  const ok = (type: string, subject: string, data: Record<string, unknown>) =>
    expect(validateEvent(envelope(type, subject, { ...data, refs: [] }))).toMatchObject({ ok: true });

  it('accepts one event of each new type', () => {
    ok('app.tunako.id.user.created', USER, {
      userUrn: USER,
      userId: 'alice',
      name: 'Alice',
      email: 'a@x.io',
    });
    ok('app.tunako.id.user.updated', USER, { userUrn: USER, userId: 'alice', changed: ['name'] });
    ok('app.tunako.id.user.disabled', USER, { userUrn: USER, userId: 'alice' });
    ok('app.tunako.id.user.enabled', USER, { userUrn: USER, userId: 'alice' });
    ok('app.tunako.id.team.created', TEAM, { teamUrn: TEAM, name: 'Sales' });
    ok('app.tunako.id.team.member.added', TEAM, { teamUrn: TEAM, userId: 'alice' });
    ok('app.tunako.id.team.member.removed', TEAM, { teamUrn: TEAM, userId: 'alice' });
    ok('app.tunako.people.employee.joined', EMP, {
      employeeUrn: EMP,
      userId: null,
      name: 'Bob',
      jobTitle: 'Accountant',
      teamUrn: null,
      managerId: null,
      startDate: '2026-01-05',
    });
    ok('app.tunako.people.employee.updated', EMP, { employeeUrn: EMP, changed: ['jobTitle'] });
    ok('app.tunako.people.employee.left', EMP, { employeeUrn: EMP, userId: 'bob', endDate: '2026-12-31' });
    ok('app.tunako.drive.folder.created', FOLDER, {
      folderUrn: FOLDER,
      name: 'Contracts',
      parentUrn: null,
      ownerId: 'alice',
    });
    ok('app.tunako.drive.file.updated', FILE, { fileUrn: FILE, version: 2, name: 'a.txt' });
    ok('app.tunako.drive.file.moved', FILE, { fileUrn: FILE, fromFolderUrn: null, toFolderUrn: FOLDER });
  });

  it('accepts a folder on file.created and rejects a bad one', () => {
    const data = { fileUrn: FILE, name: 'a', ownerId: 'alice', mimeType: 'text/plain', size: 1, refs: [] };
    expect(
      validateEvent(envelope('app.tunako.drive.file.created', FILE, { ...data, folderUrn: FOLDER })).ok,
    ).toBe(true);
    expect(
      validateEvent(envelope('app.tunako.drive.file.created', FILE, { ...data, folderUrn: 'x' })).ok,
    ).toBe(false);
  });

  it('rejects a joined employee without a start date or with a bad one', () => {
    const data = { employeeUrn: EMP, userId: null, name: 'B', jobTitle: 'J', teamUrn: null, managerId: null };
    const joined = (extra: object) =>
      validateEvent(envelope('app.tunako.people.employee.joined', EMP, { ...data, ...extra, refs: [] }));
    expect(joined({}).ok).toBe(false);
    expect(joined({ startDate: '5 January' }).ok).toBe(false);
    expect(joined({ startDate: '2026-01-05' }).ok).toBe(true);
  });

  it('keeps .deleted working for the new URN types', () => {
    for (const subject of [USER, TEAM, EMP, FOLDER])
      expect(validateEvent(envelope(deletedTypeOf(subject), subject, {})).ok).toBe(true);
  });
});

describe('the .deleted convention', () => {
  it('is open to any app and type', () => {
    for (const subject of [MSG, FILE, 'urn:tunako:acme:crm:account:a1']) {
      const e = envelope(deletedTypeOf(subject), subject, {});
      const r = validateEvent(e);
      expect(r).toMatchObject({ ok: true });
      if (r.ok) expect(isDeletedEvent(r.event)).toBe(true);
    }
  });

  it('builds the type from the URN', () => {
    expect(deletedTypeOf(FILE)).toBe('app.tunako.drive.file.deleted');
    expect(() => deletedTypeOf('nope')).toThrow(/not a URN/);
  });

  it('must name the app and type of its subject', () => {
    expect(validateEvent(envelope('app.tunako.drive.file.deleted', MSG, {})).ok).toBe(false);
    expect(validateEvent(envelope('app.tunako.chat.message.deleted', MSG, {})).ok).toBe(true);
  });

  it('carries no data', () => {
    expect(validateEvent(envelope('app.tunako.drive.file.deleted', FILE, { name: 'x' })).ok).toBe(false);
  });

  it('is not mistaken for another event', () => {
    expect(isDeletedEvent(completed() as never)).toBe(false);
  });
});

describe('the contract revision for the four phase 1 apps', () => {
  const TEAM_P = 'urn:tunako:acme:people:team:t1';
  const LEAVE = 'urn:tunako:acme:people:leave:l1';
  const valid = (type: string, subject: string, data: Record<string, unknown>) =>
    validateEvent(envelope(type, subject, { ...data, refs: [] }));

  it('accepts one event of each new type', () => {
    const account = {
      accountUrn: 'urn:tunako:acme:crm:account:a1',
      name: 'Verdier Menuiseries',
      ownerId: 'sophie',
      siren: '552100554',
      city: 'Lyon',
      refs: [],
    };
    const results = [
      ...['created', 'updated'].map((verb) =>
        valid(`app.tunako.crm.account.${verb}`, account.accountUrn, account),
      ),
      valid('app.tunako.id.team.updated', TEAM, { teamUrn: TEAM, changed: ['name'] }),
      valid('app.tunako.people.team.created', TEAM_P, {
        teamUrn: TEAM_P,
        name: 'Sales',
        parentUrn: null,
        leadId: null,
      }),
      valid('app.tunako.people.team.updated', TEAM_P, { teamUrn: TEAM_P, changed: ['name'] }),
      valid('app.tunako.people.employee.team.changed', EMP, {
        employeeUrn: EMP,
        userId: 'bob',
        teamUrns: [TEAM_P],
        previousTeamUrns: [],
        jobTitle: 'Accountant',
      }),
      ...['approved', 'refused', 'cancelled'].map((verb) =>
        valid(`app.tunako.people.leave.${verb}`, LEAVE, {
          leaveUrn: LEAVE,
          employeeUrn: EMP,
          userId: 'bob',
          startDate: '2026-08-03',
          endDate: '2026-08-07',
          halfDayEnd: true,
          days: 4.5,
        }),
      ),
      ...['id', 'drive'].map((app) =>
        valid(`app.tunako.${app}.lifecycle.reported`, EMP, {
          employeeUrn: EMP,
          phase: 'arrival',
          status: 'failed',
          reason: 'quota',
        }),
      ),
      valid('app.tunako.drive.file.version.added', FILE, { fileUrn: FILE, version: 2, size: 9, name: 'a' }),
      ...['file.trashed', 'file.restored'].map((t) =>
        valid(`app.tunako.drive.${t}`, FILE, { itemUrn: FILE, name: 'a', ownerId: 'alice' }),
      ),
      ...['folder.trashed', 'folder.restored'].map((t) =>
        valid(`app.tunako.drive.${t}`, FOLDER, { itemUrn: FOLDER, name: 'd', ownerId: 'alice' }),
      ),
      valid('app.tunako.drive.link.created', FILE, {
        targetUrn: FILE,
        linkId: 'k1',
        expiresAt: null,
        passwordProtected: true,
        allowDownload: false,
      }),
      valid('app.tunako.drive.file.text.extracted', FILE, { fileUrn: FILE, source: 'ocr', textContent: 'x' }),
    ];
    for (const r of results) expect(r).toMatchObject({ ok: true });
  });

  it('accepts the new optional fields of the extended events', () => {
    expect(
      valid('app.tunako.id.user.created', USER, {
        userUrn: USER,
        userId: 'alice',
        name: 'Alice',
        email: 'a@x.io',
        kind: 'person',
        status: 'planned',
        employeeUrn: EMP,
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.id.user.disabled', USER, { userUrn: USER, userId: 'a', reason: 'departed' }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.id.team.created', TEAM, {
        teamUrn: TEAM,
        name: 'S',
        origin: 'people',
        peopleTeamUrn: EMP,
      }).ok,
    ).toBe(true);
    const joined = {
      employeeUrn: EMP,
      userId: null,
      name: 'Bob',
      jobTitle: 'J',
      teamUrn: null,
      managerId: null,
      startDate: '2026-01-05',
      type: 'intern',
      endDate: '2026-06-30',
      email: null,
      teamUrns: [],
    };
    expect(valid('app.tunako.people.employee.joined', EMP, joined).ok).toBe(true);
    expect(
      valid('app.tunako.people.employee.left', EMP, {
        employeeUrn: EMP,
        userId: 'bob',
        endDate: '2026-12-31',
        endsAt: '2026-12-31T17:30:00.000Z',
        immediate: true,
        teamUrns: [],
        successors: { drive: 'carol' },
      }).ok,
    ).toBe(true);
  });

  it('rejects bad values in the new events', () => {
    const bad = [
      valid('app.tunako.id.lifecycle.reported', EMP, {
        employeeUrn: EMP,
        phase: 'later',
        status: 'done',
        reason: null,
      }),
      valid('app.tunako.id.lifecycle.reported', EMP, { employeeUrn: EMP, phase: 'arrival', status: 'done' }),
      valid('app.tunako.drive.file.version.added', FILE, { fileUrn: FILE, version: 1, size: 9, name: 'a' }),
      valid('app.tunako.drive.file.text.extracted', FILE, {
        fileUrn: FILE,
        source: 'guess',
        textContent: 'x',
      }),
      valid('app.tunako.id.user.disabled', USER, { userUrn: USER, userId: 'a', reason: 'bored' }),
      valid('app.tunako.people.employee.joined', EMP, {
        employeeUrn: EMP,
        userId: null,
        name: 'B',
        jobTitle: 'J',
        teamUrn: null,
        managerId: null,
        startDate: '2026-01-05',
        type: 'volunteer',
      }),
    ];
    for (const r of bad) expect(r.ok).toBe(false);
  });

  it('keeps .deleted working for a People team and leave', () => {
    for (const subject of [TEAM_P, LEAVE])
      expect(validateEvent(envelope(deletedTypeOf(subject), subject, {})).ok).toBe(true);
  });
});

describe('the completing revision: the rest of the MVP', () => {
  const SECRET = 'urn:tunako:acme:vault:secret:s1';
  const REQ = 'urn:tunako:acme:home:request:r1';
  const BACKUP = 'urn:tunako:acme:drive:backup:b1';
  const valid = (type: string, subject: string, data: Record<string, unknown>) =>
    validateEvent(envelope(type, subject, { ...data, refs: [] }));

  it('accepts one event of each new type', () => {
    const results = [
      valid('app.tunako.id.security.notice', USER, {
        userUrn: USER,
        userId: 'alice',
        email: 'a@x.io',
        notice: 'passkey-added',
        notMeUrl: 'https://id.example/not-me/abc',
      }),
      valid('app.tunako.id.user.compromised', USER, { userUrn: USER, userId: 'alice', declaredBy: 'root' }),
      valid('app.tunako.id.session.revoked', USER, {
        userUrn: USER,
        userId: 'alice',
        sid: null,
        revokedAt: '2026-01-01T10:00:00.000Z',
      }),
      valid('app.tunako.id.team.approles.changed', TEAM, {
        teamUrn: TEAM,
        appRoles: [{ app: 'expenses', role: 'approver' }],
      }),
      valid('app.tunako.vault.rotation.requested', USER, {
        userUrn: USER,
        employeeUrn: EMP,
        reason: 'departure',
        secrets: [{ secretUrn: SECRET, title: 'Bank portal' }],
      }),
      valid('app.tunako.vault.secret.rotated', SECRET, { secretUrn: SECRET }),
      valid('app.tunako.devices.equipment.returned', EMP, { employeeUrn: EMP, userId: null }),
      valid('app.tunako.drive.file.quarantined', FILE, {
        fileUrn: FILE,
        name: 'a.exe',
        ownerId: 'alice',
        signature: 'Eicar',
      }),
      ...['archived', 'unarchived'].map((verb) =>
        valid(`app.tunako.drive.folder.${verb}`, FOLDER, { folderUrn: FOLDER, name: 'Old' }),
      ),
      valid('app.tunako.drive.backup.reported', BACKUP, {
        app: 'drive',
        status: 'ok',
        startedAt: '2026-12-11T01:00:00.000Z',
        finishedAt: '2026-12-11T01:20:00.000Z',
        sizeBytes: 1024,
        message: null,
      }),
      valid('app.tunako.home.privacy.requested', REQ, {
        requestUrn: REQ,
        kind: 'erasure',
        subjectUserId: 'bob',
      }),
      ...['id', 'people', 'drive'].map((app) =>
        valid(`app.tunako.${app}.privacy.reported`, REQ, {
          requestUrn: REQ,
          app,
          status: 'partial',
          summary: 'kept 3 files under retention',
          exportFileUrn: FILE,
        }),
      ),
    ];
    for (const r of results) expect(r).toMatchObject({ ok: true });
  });

  it('accepts the guest type, the template, the URNs a lifecycle report carries and a deposit link', () => {
    expect(
      valid('app.tunako.people.employee.joined', EMP, {
        employeeUrn: EMP,
        userId: null,
        name: 'G',
        jobTitle: 'Auditor',
        teamUrn: null,
        managerId: null,
        startDate: '2026-01-05',
        type: 'guest',
        sponsorId: 'e9',
        endDate: '2026-02-01',
        template: { computerProfile: 'linux', software: ['git'], vaults: ['ops'], groupIds: ['g1'] },
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.drive.lifecycle.reported', EMP, {
        employeeUrn: EMP,
        phase: 'arrival',
        status: 'done',
        reason: null,
        urns: { welcomeFolder: FOLDER, hrFolder: FOLDER },
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.id.user.created', USER, {
        userUrn: USER,
        userId: 'g',
        name: 'G',
        email: 'g@x.io',
        kind: 'guest',
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.drive.link.created', FOLDER, {
        targetUrn: FOLDER,
        linkId: 'k',
        expiresAt: '2026-12-31T00:00:00.000Z',
        passwordProtected: false,
        allowDownload: false,
        kind: 'deposit',
      }).ok,
    ).toBe(true);
  });

  it('rejects bad values', () => {
    const bad = [
      valid('app.tunako.id.security.notice', USER, {
        userUrn: USER,
        userId: 'a',
        email: null,
        notice: 'sneezed',
        notMeUrl: 'x',
      }),
      valid('app.tunako.vault.rotation.requested', USER, {
        userUrn: USER,
        employeeUrn: null,
        reason: 'fun',
        secrets: [],
      }),
      valid('app.tunako.drive.backup.reported', BACKUP, {
        app: 'drive',
        status: 'maybe',
        startedAt: 'x',
        finishedAt: 'y',
        sizeBytes: null,
        message: null,
      }),
      valid('app.tunako.home.privacy.requested', REQ, {
        requestUrn: REQ,
        kind: 'curiosity',
        subjectUserId: 'b',
      }),
      valid('app.tunako.drive.lifecycle.reported', EMP, {
        employeeUrn: EMP,
        phase: 'arrival',
        status: 'done',
        reason: null,
        urns: { x: 'not-a-urn' },
      }),
    ];
    for (const r of bad) expect(r.ok).toBe(false);
  });
});

describe('phase 2: Chat, Mail, Notes and Tasks', () => {
  const CHAN = 'urn:tunako:acme:chat:channel:direction';
  const CONV = 'urn:tunako:acme:chat:conversation:d1';
  const CALL = 'urn:tunako:acme:chat:call:c1';
  const MAILBOX = 'urn:tunako:acme:mail:mailbox:mb1';
  const CAL = 'urn:tunako:acme:mail:calendar:cal1';
  const EVENT = 'urn:tunako:acme:mail:event:e1';
  const SPACE = 'urn:tunako:acme:notes:space:s1';
  const PAGE = 'urn:tunako:acme:notes:page:p1';
  const PROJECT = 'urn:tunako:acme:tasks:project:pr1';
  const valid = (type: string, subject: string, data: Record<string, unknown>) =>
    validateEvent(envelope(type, subject, { ...data, refs: [] }));

  it('accepts one event of each new type', () => {
    const results = [
      valid('app.tunako.chat.channel.created', CHAN, {
        channelUrn: CHAN,
        name: 'direction',
        visibility: 'private',
        createdBy: 'alice',
        driveFolderUrn: FOLDER,
        linkedProjectUrn: null,
      }),
      valid('app.tunako.chat.channel.archived', CHAN, {
        channelUrn: CHAN,
        name: 'direction',
        deleted: true,
        archivedBy: 'alice',
        driveFolderUrn: FOLDER,
        retainFilesDays: 90,
      }),
      valid('app.tunako.chat.call.ended', CALL, {
        callUrn: CALL,
        channelUrn: CHAN,
        conversationUrn: null,
        eventUrn: EVENT,
        startedBy: 'alice',
        startedAt: '2026-12-12T10:00:00.000Z',
        endedAt: '2026-12-12T10:24:00.000Z',
        durationSeconds: 1440,
        participants: [
          { userId: 'alice', name: 'Alice', guest: false },
          { userId: null, name: 'Nicolas Verdier', guest: true },
        ],
        recordingFileUrn: null,
      }),
      valid('app.tunako.chat.conversation.notified', CONV, {
        conversationUrn: CONV,
        senderId: 'alice',
        recipientIds: ['bob'],
        seq: 42,
      }),
      valid('app.tunako.mail.mailbox.provisioned', MAILBOX, {
        mailboxUrn: MAILBOX,
        kind: 'personal',
        userId: 'alice',
        employeeUrn: EMP,
        address: 'alice@acme.io',
        aliases: ['a.martin@acme.io'],
        quotaBytes: 26843545600,
      }),
      ...['created', 'updated', 'cancelled'].map((verb) =>
        valid(`app.tunako.mail.event.${verb}`, EVENT, {
          eventUrn: EVENT,
          calendarUrn: CAL,
          title: 'Point devis',
          start: '2026-12-16T09:30:00.000Z',
          end: '2026-12-16T10:15:00.000Z',
          allDay: false,
          timezone: 'Europe/Paris',
          organizerId: 'alice',
          attendeeUserIds: ['bob'],
          externalAttendees: 1,
          callUrn: CALL,
          kind: 'event',
          ...(verb === 'updated' ? { changed: ['time', 'attendees'] } : {}),
        }),
      ),
      valid('app.tunako.mail.booking.created', EVENT, {
        eventUrn: EVENT,
        bookingPageId: 'bp1',
        bookingPageName: 'Premier rendez-vous',
        hostId: 'alice',
        start: '2026-12-14T09:20:00.000Z',
        end: '2026-12-14T09:50:00.000Z',
        timezone: 'Europe/Paris',
        guestName: 'Nadia Verdier',
        guestEmail: 'nadia@verdier.example',
        createCrmContact: true,
      }),
      valid('app.tunako.notes.page.created', PAGE, {
        pageUrn: PAGE,
        spaceUrn: SPACE,
        parentUrn: null,
        title: 'Conditions de remise',
        kind: 'meeting',
        authorId: 'alice',
        eventUrn: EVENT,
        textContent: '# Conditions',
      }),
      valid('app.tunako.notes.page.updated', PAGE, {
        pageUrn: PAGE,
        spaceUrn: SPACE,
        title: 'Conditions de remise',
        changed: ['content'],
        editorIds: ['alice', 'bob'],
        version: 4,
        mentions: ['carol'],
      }),
      ...['trashed', 'restored'].map((verb) =>
        valid(`app.tunako.notes.page.${verb}`, PAGE, {
          pageUrn: PAGE,
          spaceUrn: SPACE,
          title: 'Brouillon',
          actorId: 'alice',
          descendants: 2,
        }),
      ),
      valid('app.tunako.notes.comment.created', PAGE, {
        pageUrn: PAGE,
        commentId: 'c1',
        parentCommentId: null,
        authorId: 'alice',
        text: 'peux-tu confirmer ?',
        mentions: ['bob'],
      }),
      valid('app.tunako.notes.space.created', SPACE, {
        spaceUrn: SPACE,
        name: 'Commerce',
        kind: 'team',
        restricted: false,
        ownerId: 'alice',
        teamUrn: TEAM,
      }),
      valid('app.tunako.notes.space.permissions.changed', SPACE, {
        spaceUrn: SPACE,
        restricted: true,
        grants: [{ subjectType: 'team', subjectId: 't1', role: 'editor' }],
        previousGrants: [{ subjectType: 'organization', subjectId: 'acme', role: 'reader' }],
      }),
      valid('app.tunako.tasks.task.assigned', TASK, {
        taskUrn: TASK,
        title: 'Relancer Verdier',
        assigneeId: 'bob',
        previousAssigneeId: null,
        assignedBy: 'alice',
        reason: 'creation',
        projectUrn: PROJECT,
        dueOn: '2026-12-18',
      }),
      valid('app.tunako.tasks.task.due.changed', TASK, {
        taskUrn: TASK,
        title: 'Relancer Verdier',
        assigneeId: 'bob',
        projectUrn: null,
        previousDueOn: '2026-12-11',
        dueOn: '2026-12-14',
        dueTime: '17:00',
        changedBy: 'alice',
      }),
      valid('app.tunako.tasks.task.updated', TASK, {
        taskUrn: TASK,
        title: 'Relancer Verdier',
        changed: ['status'],
        status: 'in_progress',
        statusLabel: 'En cours',
        mentions: ['carol'],
      }),
      valid('app.tunako.tasks.task.reminded', TASK, {
        taskUrn: TASK,
        title: 'Relancer Verdier',
        assigneeId: 'bob',
        dueOn: '2026-12-18',
        dueTime: '10:00',
        minutesBefore: 1440,
      }),
      valid('app.tunako.tasks.handover.completed', USER, {
        fromUserId: 'thomas',
        toUserId: 'karim',
        reason: 'departure',
        count: 1,
        tasks: [{ taskUrn: TASK, title: 'Commander les ferrures', projectUrn: PROJECT, dueOn: null }],
      }),
      valid('app.tunako.tasks.project.created', PROJECT, {
        projectUrn: PROJECT,
        name: 'Arrivée Inès Garnier',
        kind: 'project',
        ownerId: 'alice',
        templateId: 'tpl1',
        driveFolderUrn: null,
        chatChannelUrn: null,
        sourceUrn: EMP,
        purpose: 'arrival',
      }),
      valid('app.tunako.tasks.project.members.changed', PROJECT, {
        projectUrn: PROJECT,
        grants: [{ subjectType: 'team', subjectId: 't1', role: 'reader' }],
        previousGrants: [],
      }),
      ...['chat', 'mail', 'notes', 'tasks'].map((app) =>
        valid(`app.tunako.${app}.lifecycle.reported`, EMP, {
          employeeUrn: EMP,
          phase: 'arrival',
          status: 'done',
          reason: null,
          urns: app === 'mail' ? { mailbox: MAILBOX } : app === 'tasks' ? { arrivalProject: PROJECT } : {},
        }),
      ),
    ];
    for (const r of results) expect(r).toMatchObject({ ok: true });
  });

  it('keeps the end to end encrypted conversation content out of every event', () => {
    const notified = { conversationUrn: CONV, senderId: 'alice', recipientIds: ['bob'], seq: 1 };
    expect(valid('app.tunako.chat.conversation.notified', CONV, notified).ok).toBe(true);
    // No field can carry a body, a preview or a mention.
    for (const leak of [{ text: 'hi' }, { preview: 'hi' }, { mentions: ['bob'] }, { payload: 'AAAA' }]) {
      expect(valid('app.tunako.chat.conversation.notified', CONV, { ...notified, ...leak }).ok).toBe(false);
    }
    expect(valid('app.tunako.chat.conversation.notified', CONV, { ...notified, recipientIds: [] }).ok).toBe(
      false,
    );
    expect(valid('app.tunako.chat.conversation.notified', CONV, { ...notified, seq: 0 }).ok).toBe(false);
    // A call event names who was there, never what was said.
    const ended = {
      callUrn: CALL,
      startedBy: 'alice',
      startedAt: '2026-12-12T10:00:00.000Z',
      endedAt: '2026-12-12T10:01:00.000Z',
      durationSeconds: 60,
      participants: [],
    };
    expect(valid('app.tunako.chat.call.ended', CALL, ended).ok).toBe(true);
    expect(valid('app.tunako.chat.call.ended', CALL, { ...ended, transcript: 'x' }).ok).toBe(false);
  });

  it('accepts the phase 2 fields of the revised events and still accepts the old ones', () => {
    expect(
      valid('app.tunako.chat.message.created', MSG, {
        messageUrn: MSG,
        channelUrn: CH,
        authorId: 'alice',
        text: 'hi <@bob>',
        mentions: ['bob'],
        attachments: [FILE],
        everyone: false,
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.tasks.task.created', TASK, {
        taskUrn: TASK,
        title: 't',
        createdBy: 'alice',
        projectUrn: PROJECT,
        parentUrn: null,
        priority: 'urgent',
        dueTime: '09:30',
        watcherIds: ['bob'],
        recurrenceOf: null,
        mentions: ['bob'],
      }).ok,
    ).toBe(true);
    expect(
      valid('app.tunako.tasks.task.completed', TASK, {
        taskUrn: TASK,
        title: 't',
        completedBy: 'alice',
        assigneeId: 'alice',
        projectUrn: null,
        dueOn: '2026-12-18',
        nextOccurrenceUrn: null,
      }).ok,
    ).toBe(true);
  });

  it('rejects bad values in the new events', () => {
    const bad = [
      valid('app.tunako.chat.channel.created', CHAN, {
        channelUrn: CHAN,
        name: 'x',
        visibility: 'secret',
        createdBy: 'a',
      }),
      valid('app.tunako.mail.event.updated', EVENT, {
        eventUrn: EVENT,
        calendarUrn: CAL,
        title: 't',
        start: 'x',
        end: 'y',
        allDay: false,
        organizerId: 'a',
        attendeeUserIds: [],
        changed: ['colour'],
      }),
      valid('app.tunako.notes.page.created', PAGE, {
        pageUrn: PAGE,
        spaceUrn: SPACE,
        title: 't',
        kind: 'database',
        authorId: 'a',
      }),
      valid('app.tunako.notes.space.permissions.changed', SPACE, {
        spaceUrn: SPACE,
        restricted: false,
        grants: [{ subjectType: 'team', subjectId: 't1', role: 'owner' }],
        previousGrants: [],
      }),
      valid('app.tunako.tasks.task.updated', TASK, {
        taskUrn: TASK,
        title: 't',
        changed: ['status'],
        status: 'open',
      }),
      valid('app.tunako.tasks.task.assigned', TASK, {
        taskUrn: TASK,
        title: 't',
        assigneeId: 'b',
        assignedBy: 'a',
        reason: 'because',
      }),
      valid('app.tunako.tasks.task.due.changed', TASK, {
        taskUrn: TASK,
        title: 't',
        assigneeId: null,
        previousDueOn: null,
        dueOn: '18 December',
        changedBy: 'a',
      }),
      valid('app.tunako.tasks.handover.completed', USER, {
        fromUserId: 'a',
        toUserId: 'b',
        reason: 'holiday',
        count: 0,
        tasks: [],
      }),
    ];
    for (const r of bad) expect(r.ok).toBe(false);
  });

  it('keeps .deleted working for the new URN types', () => {
    for (const subject of [
      CONV,
      CALL,
      MAILBOX,
      EVENT,
      SPACE,
      PAGE,
      PROJECT,
      'urn:tunako:acme:mail:mailthread:t1',
    ])
      expect(validateEvent(envelope(deletedTypeOf(subject), subject, {})).ok).toBe(true);
  });
});

describe('phase 3: CRM, Docs, Sign and Expenses', () => {
  const OPP = 'urn:tunako:acme:crm:opportunity:o1';
  const ACCOUNT = 'urn:tunako:acme:crm:account:a1';
  const REQ = 'urn:tunako:acme:sign:signrequest:s1';
  const PDF = 'urn:tunako:acme:drive:file:pdf1';
  const REPORT = 'urn:tunako:acme:expenses:report:r1';
  const EXPENSE = 'urn:tunako:acme:expenses:expense:x1';
  const valid = (type: string, subject: string, data: Record<string, unknown>) =>
    validateEvent(envelope(type, subject, { ...data, refs: [] }));

  const closed = {
    opportunityUrn: OPP,
    accountUrn: ACCOUNT,
    name: 'Parc de fenêtres Villeurbanne',
    accountName: 'Verdier Menuiseries',
    outcome: 'won',
    amount: 18420,
    currency: 'EUR',
    ownerId: 'camille',
    pipeline: 'Ventes menuiserie',
    reason: 'Prix compétitif',
    closedOn: '2026-12-12',
    signRequestUrn: REQ,
  };
  const sent = {
    requestUrn: REQ,
    title: 'Devis Verdier Menuiseries v3',
    senderId: 'camille',
    fileUrn: PDF,
    fileVersion: 3,
    sourceFileUrn: FILE,
    originUrn: OPP,
    dueAt: '2026-12-18T17:00:00.000Z',
    level: 'simple',
    signers: [
      { name: 'Hélène Verdier', internal: false, userId: null, role: 'signer', step: 1 },
      { name: 'Camille Roux', internal: true, userId: 'camille', role: 'signer', step: 2 },
      { name: 'Sofia Lambert', internal: true, userId: 'sofia', role: 'copy', step: 1 },
    ],
  };
  const decided = {
    reportUrn: REPORT,
    title: 'Frais de novembre 2026',
    employeeId: 'camille',
    decidedBy: 'sofia',
    decision: 'approved',
    reason: null,
    total: 137.28,
    currency: 'EUR',
    reimbursementOn: '2026-12-15',
  };

  it('accepts one event of each new type', () => {
    const results = [
      ...['won', 'lost'].map((verb) =>
        valid(`app.tunako.crm.opportunity.${verb}`, OPP, { ...closed, outcome: verb }),
      ),
      valid('app.tunako.docs.document.created', FILE, {
        fileUrn: FILE,
        name: 'Devis Verdier v3',
        kind: 'text',
        format: 'docx',
        templateId: 'tpl-devis',
        templateName: 'Devis client, menuiserie',
        folderUrn: FOLDER,
        createdBy: 'camille',
        mergedFromUrn: OPP,
      }),
      valid('app.tunako.docs.comment.created', FILE, {
        fileUrn: FILE,
        fileName: 'Contrat-cadre Verdier.docx',
        commentId: 'c1',
        parentCommentId: null,
        authorId: 'karim',
        text: '@Marion doit confirmer la marge',
        mentions: ['marion'],
      }),
      valid('app.tunako.sign.request.sent', REQ, sent),
      valid('app.tunako.sign.request.completed', REQ, {
        requestUrn: REQ,
        title: 'Devis Verdier Menuiseries v3',
        senderId: 'camille',
        fileUrn: PDF,
        signedFileUrn: 'urn:tunako:acme:drive:file:pdf2',
        proofFileUrn: 'urn:tunako:acme:drive:file:pdf3',
        sourceFileUrn: FILE,
        originUrn: OPP,
        completedAt: '2026-12-12T10:02:11.000Z',
        signers: [
          { name: 'Hélène Verdier', userId: null, signedAt: '2026-12-12T09:14:38.000Z' },
          { name: 'Camille Roux', userId: 'camille', signedAt: '2026-12-12T10:02:11.000Z' },
        ],
      }),
      ...['refused', 'cancelled', 'expired'].map((outcome) =>
        valid(`app.tunako.sign.request.${outcome}`, REQ, {
          requestUrn: REQ,
          title: 'Contrat de sous-traitance',
          senderId: 'sofia',
          outcome,
          reason: outcome === 'expired' ? null : 'Montant à revoir',
          refusedBy: outcome === 'refused' ? { name: 'Marc Morel', userId: null } : null,
          fileUrn: PDF,
          sourceFileUrn: null,
          originUrn: null,
          closedAt: '2026-12-11T17:40:00.000Z',
        }),
      ),
      valid('app.tunako.expenses.report.submitted', REPORT, {
        reportUrn: REPORT,
        title: 'Déplacement Grenoble, Atelier Morel',
        employeeId: 'camille',
        approverId: 'sofia',
        total: 249.5,
        currency: 'EUR',
        expenseCount: 5,
        period: '2026-12',
        capExceeded: true,
        rebillable: false,
        resubmission: false,
      }),
      ...['approved', 'refused', 'changes.requested'].map((verb) =>
        valid(`app.tunako.expenses.report.${verb}`, REPORT, {
          ...decided,
          decision: verb === 'changes.requested' ? 'changes_requested' : verb,
          reason: verb === 'approved' ? null : 'Ticket sans détail de TVA',
          reimbursementOn: verb === 'approved' ? '2026-12-15' : null,
        }),
      ),
      valid('app.tunako.expenses.report.reimbursed', REPORT, {
        reportUrn: REPORT,
        title: 'Frais de novembre 2026',
        employeeId: 'camille',
        markedBy: 'marion',
        reimbursedOn: '2026-12-15',
        amount: 137.28,
        currency: 'EUR',
      }),
      valid('app.tunako.expenses.receipt.requested', EXPENSE, {
        expenseUrn: EXPENSE,
        employeeId: 'camille',
        reason: 'unreadable',
        note: null,
        receiptFileUrn: FILE,
      }),
      ...['crm', 'docs', 'expenses'].map((app) =>
        valid(`app.tunako.${app}.lifecycle.reported`, EMP, {
          employeeUrn: EMP,
          phase: 'arrival',
          status: 'done',
          reason: null,
          urns: {},
        }),
      ),
    ];
    for (const r of results) expect(r).toMatchObject({ ok: true });
  });

  it('keeps the personal data of an external signer to a name', () => {
    const external = { ...sent.signers[0], email: 'h.verdier@verdier-menuiseries.fr' };
    expect(valid('app.tunako.sign.request.sent', REQ, { ...sent, signers: [external] }).ok).toBe(false);
    expect(
      valid('app.tunako.sign.request.sent', REQ, { ...sent, signers: [{ ...external, ip: '1.2.3.4' }] }).ok,
    ).toBe(false);
    expect(valid('app.tunako.sign.request.sent', REQ, { ...sent, signers: [] }).ok).toBe(false);
  });

  it('rejects bad values in the new events', () => {
    const bad = [
      valid('app.tunako.crm.account.created', 'urn:tunako:acme:crm:account:a1', {
        accountUrn: 'urn:tunako:acme:crm:account:a1',
        ownerId: 'sophie',
        refs: [],
      }),
      valid('app.tunako.crm.opportunity.won', OPP, { ...closed, outcome: 'open' }),
      valid('app.tunako.crm.opportunity.won', OPP, { ...closed, currency: 'euro' }),
      valid('app.tunako.crm.opportunity.won', OPP, { ...closed, closedOn: '12/12/2026' }),
      valid('app.tunako.docs.document.created', FILE, {
        fileUrn: FILE,
        name: 'x',
        kind: 'database',
        createdBy: 'a',
        folderUrn: FOLDER,
      }),
      valid('app.tunako.sign.request.sent', REQ, { ...sent, level: 'basic' }),
      valid('app.tunako.sign.request.sent', REQ, { ...sent, fileVersion: 0 }),
      valid('app.tunako.sign.request.sent', REQ, {
        ...sent,
        signers: [{ name: 'x', internal: true, role: 'witness', step: 1 }],
      }),
      valid('app.tunako.sign.request.refused', REQ, {
        requestUrn: REQ,
        title: 't',
        senderId: 's',
        outcome: 'deleted',
        closedAt: '2026-12-11T17:40:00.000Z',
      }),
      valid('app.tunako.expenses.report.submitted', REPORT, {
        reportUrn: REPORT,
        title: 't',
        employeeId: 'a',
        approverId: 'b',
        total: 10,
        currency: 'EUR',
        expenseCount: 0,
        period: '2026-12',
      }),
      valid('app.tunako.expenses.report.submitted', REPORT, {
        reportUrn: REPORT,
        title: 't',
        employeeId: 'a',
        approverId: 'b',
        total: 10,
        currency: 'EUR',
        expenseCount: 1,
        period: 'December',
      }),
      valid('app.tunako.expenses.report.refused', REPORT, { ...decided, decision: 'rejected' }),
      valid('app.tunako.expenses.report.reimbursed', REPORT, {
        reportUrn: REPORT,
        title: 't',
        employeeId: 'a',
        markedBy: 'm',
        reimbursedOn: 'yesterday',
        amount: 1,
        currency: 'EUR',
      }),
      valid('app.tunako.expenses.receipt.requested', EXPENSE, {
        expenseUrn: EXPENSE,
        employeeId: 'a',
        reason: 'torn',
        receiptFileUrn: FILE,
      }),
      // No card number or bank detail has a field in an Expenses event.
      valid('app.tunako.expenses.report.approved', REPORT, { ...decided, iban: 'FR76...' }),
    ];
    for (const r of bad) expect(r.ok).toBe(false);
  });

  it('keeps .deleted working for the new URN types', () => {
    for (const subject of [
      ACCOUNT,
      OPP,
      'urn:tunako:acme:crm:contact:c1',
      'urn:tunako:acme:crm:lead:l1',
      REQ,
      REPORT,
      EXPENSE,
    ]) {
      expect(validateEvent(envelope(deletedTypeOf(subject), subject, {})).ok).toBe(true);
    }
  });
});
