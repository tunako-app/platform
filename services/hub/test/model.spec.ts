import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OpenFgaClient } from '@openfga/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The real stack/openfga/model.json against a real OpenFGA: the Phase 1 relations (team, folder, employee).
const URL = process.env.TEST_OPENFGA_URL ?? 'http://127.0.0.1:5180';
const MODEL = JSON.parse(
  readFileSync(join(__dirname, '../../../stack/openfga/model.json'), 'utf8'),
  (_k, v) => (v === null ? undefined : v),
);

describe('the authorization model', () => {
  let fga: OpenFgaClient;
  let storeId: string;
  const can = async (user: string, relation: string, object: string) =>
    (await fga.check({ user: `user:${user}`, relation, object })).allowed === true;

  beforeAll(async () => {
    const admin = new OpenFgaClient({ apiUrl: URL });
    storeId = (await admin.createStore({ name: `model-test-${randomBytes(4).toString('hex')}` })).id;
    fga = new OpenFgaClient({ apiUrl: URL, storeId });
    await fga.writeAuthorizationModel(MODEL);
    await fga.write({
      writes: [
        { user: 'user:alice', relation: 'member', object: 'team:sales' },
        { user: 'team:sales#member', relation: 'reader', object: 'folder:contracts' },
        { user: 'folder:contracts', relation: 'parent', object: 'folder:2026' },
        { user: 'folder:2026', relation: 'parent', object: 'file:f1' },
        { user: 'user:bob', relation: 'owner', object: 'folder:private' },
        { user: 'folder:private', relation: 'parent', object: 'file:f2' },
        { user: 'user:carol', relation: 'reader', object: 'file:f3' },
        { user: 'organization:acme', relation: 'org', object: 'employee:e1' },
        { user: 'user:dave', relation: 'member', object: 'organization:acme' },
        { user: 'user:erin', relation: 'hr', object: 'organization:acme' },
        { user: 'user:fred', relation: 'director', object: 'organization:acme' },
        { user: 'user:gina', relation: 'person', object: 'employee:e1' },
        { user: 'user:hank', relation: 'manager', object: 'employee:e1' },
        { user: 'organization:acme', relation: 'org', object: 'leave:l1' },
        { user: 'employee:e1', relation: 'employee', object: 'leave:l1' },
        { user: 'organization:acme#member', relation: 'reader', object: 'folder:company' },
        { user: 'organization:acme#admin', relation: 'editor', object: 'folder:company' },
        { user: 'user:dave', relation: 'admin', object: 'organization:acme' },
        { user: 'team:sales#member', relation: 'editor', object: 'folder:team-sales' },
        { user: 'folder:team-sales', relation: 'parent', object: 'file:f4' },
        { user: 'user:ivan', relation: 'member', object: 'organization:acme' },
        { user: 'organization:acme#hr', relation: 'editor', object: 'folder:hr-space' },
        { user: 'folder:hr-space', relation: 'parent', object: 'folder:hr-bob' },
        { user: 'folder:hr-bob', relation: 'parent', object: 'file:f6' },
        { user: 'user:alice', relation: 'editor', object: 'folder:shared-edit' },
        { user: 'folder:shared-edit', relation: 'parent', object: 'folder:below' },
        { user: 'folder:below', relation: 'parent', object: 'file:f5' },
      ],
    });
  });

  afterAll(async () => {
    await fga.deleteStore();
  });

  it('lets a team member see a folder shared with the team, its subfolders and their files', async () => {
    expect(await can('alice', 'viewer', 'folder:contracts')).toBe(true);
    expect(await can('alice', 'viewer', 'folder:2026')).toBe(true);
    expect(await can('alice', 'viewer', 'file:f1')).toBe(true);
    expect(await can('bob', 'viewer', 'file:f1')).toBe(false);
  });

  it('lets a folder owner see what is inside, and nobody else', async () => {
    expect(await can('bob', 'viewer', 'file:f2')).toBe(true);
    expect(await can('alice', 'viewer', 'file:f2')).toBe(false);
  });

  it('keeps a file shared with one user working without a folder', async () => {
    expect(await can('carol', 'viewer', 'file:f3')).toBe(true);
    expect(await can('alice', 'viewer', 'file:f3')).toBe(false);
  });

  it('lets an organization member see an employee', async () => {
    expect(await can('dave', 'viewer', 'employee:e1')).toBe(true);
    expect(await can('alice', 'viewer', 'employee:e1')).toBe(false);
  });

  it('splits a record in levels: the manager and HR see more, the person sees their own', async () => {
    expect(await can('dave', 'manager_viewer', 'employee:e1')).toBe(false);
    expect(await can('hank', 'manager_viewer', 'employee:e1')).toBe(true);
    expect(await can('erin', 'manager_viewer', 'employee:e1')).toBe(true);
    expect(await can('gina', 'manager_viewer', 'employee:e1')).toBe(true);
    expect(await can('hank', 'hr_viewer', 'employee:e1')).toBe(false);
    expect(await can('erin', 'hr_viewer', 'employee:e1')).toBe(true);
    expect(await can('gina', 'hr_viewer', 'employee:e1')).toBe(true);
    expect(await can('erin', 'self_viewer', 'employee:e1')).toBe(false);
    expect(await can('gina', 'self_viewer', 'employee:e1')).toBe(true);
  });

  it('lets the person, their manager and HR see a leave request, the manager and HR decide it', async () => {
    for (const who of ['gina', 'hank', 'erin']) expect(await can(who, 'viewer', 'leave:l1')).toBe(true);
    expect(await can('dave', 'viewer', 'leave:l1')).toBe(false);
    expect(await can('hank', 'approver', 'leave:l1')).toBe(true);
    expect(await can('erin', 'approver', 'leave:l1')).toBe(true);
    expect(await can('gina', 'approver', 'leave:l1')).toBe(false);
  });

  it('holds the organization roles, the director included', async () => {
    expect(await can('fred', 'director', 'organization:acme')).toBe(true);
    expect(await can('dave', 'director', 'organization:acme')).toBe(false);
    expect(await can('erin', 'hr', 'organization:acme')).toBe(true);
  });

  it('gives the company space to everybody to read and to the admins to edit', async () => {
    expect(await can('ivan', 'viewer', 'folder:company')).toBe(true);
    expect(await can('ivan', 'can_edit', 'folder:company')).toBe(false);
    expect(await can('dave', 'can_edit', 'folder:company')).toBe(true);
  });

  it('lets an editor, directly or through a team, edit below a folder and a reader only read', async () => {
    expect(await can('alice', 'can_edit', 'file:f4')).toBe(true);
    expect(await can('alice', 'can_edit', 'file:f5')).toBe(true);
    expect(await can('bob', 'can_edit', 'file:f4')).toBe(false);
    expect(await can('alice', 'can_edit', 'file:f1')).toBe(false);
    expect(await can('alice', 'viewer', 'file:f1')).toBe(true);
  });

  it('keeps the HR space to the hr role, folders and files below included', async () => {
    expect(await can('erin', 'can_edit', 'file:f6')).toBe(true);
    expect(await can('dave', 'viewer', 'file:f6')).toBe(false);
    expect(await can('ivan', 'viewer', 'folder:hr-bob')).toBe(false);
  });
});

// Phase 2: Chat, Tasks, Notes and Mail relations, the audiences Drive shares with, and the leaks that must
// stay shut (a guest in Drive, an admin in a mailbox, a private list, a restricted space).
describe('the authorization model, phase 2', () => {
  let fga: OpenFgaClient;
  const can = async (user: string, relation: string, object: string) =>
    (await fga.check({ user: `user:${user}`, relation, object })).allowed === true;

  beforeAll(async () => {
    const admin = new OpenFgaClient({ apiUrl: URL });
    const { id } = await admin.createStore({ name: `model-test-p2-${randomBytes(4).toString('hex')}` });
    fga = new OpenFgaClient({ apiUrl: URL, storeId: id });
    await fga.writeAuthorizationModel(MODEL);
    const t = (user: string, relation: string, object: string) => ({ user, relation, object });
    await fga.write({
      writes: [
        t('user:alice', 'member', 'organization:acme'),
        t('user:bob', 'member', 'organization:acme'),
        t('user:carol', 'member', 'organization:acme'),
        t('user:root', 'admin', 'organization:acme'),
        t('user:alice', 'member', 'team:sales'),
        // Chat: a public channel, a private one with a guest, a conversation, calls, the channel's Drive folder
        t('organization:acme', 'org', 'channel:general'),
        t('user:alice', 'owner', 'channel:priv'),
        t('user:alice', 'roster', 'channel:priv'),
        t('user:gus', 'guest', 'channel:priv'),
        t('channel:priv', 'channel', 'message:m1'),
        t('user:alice', 'participant', 'conversation:d1'),
        t('user:bob', 'participant', 'conversation:d1'),
        t('channel:priv', 'channel', 'call:c1'),
        t('user:bob', 'host', 'call:c1'),
        t('conversation:d1', 'conversation', 'call:c2'),
        t('channel:priv#roster', 'editor', 'folder:channel-files'),
        t('channel:priv#reader', 'reader', 'folder:channel-files'),
        // Tasks: a project given to a group, a personal list, a task with no project
        t('team:sales#member', 'editor', 'project:p1'),
        t('user:bob', 'owner', 'project:p1'),
        t('project:p1', 'project', 'task:t1'),
        t('user:carol', 'assignee', 'task:t1'),
        t('user:carol', 'owner', 'project:mine'),
        t('project:mine', 'project', 'task:t2'),
        t('user:alice', 'creator', 'task:t3'),
        t('project:p1#can_edit', 'editor', 'folder:project-files'),
        // Notes: a team space, the company space, a personal space
        t('team:sales#member', 'editor', 'space:team'),
        t('user:bob', 'owner', 'space:team'),
        t('organization:acme#member', 'reader', 'space:company'),
        t('user:carol', 'owner', 'space:personal'),
        t('space:team', 'space', 'page:p1'),
        t('space:company', 'space', 'page:p0'),
        t('space:personal', 'space', 'page:p2'),
        t('space:team#can_edit', 'editor', 'folder:space-files'),
        // Mail: a personal mailbox, a shared one, a thread made citable, a calendar and its event
        t('user:alice', 'owner', 'mailbox:alice'),
        t('user:bob', 'manager', 'mailbox:support'),
        t('team:sales#member', 'member', 'mailbox:support'),
        t('mailbox:support', 'mailbox', 'mailthread:th1'),
        t('mailbox:support#viewer', 'reader', 'folder:mail-files'),
        t('user:alice', 'owner', 'calendar:alice'),
        t('calendar:alice', 'calendar', 'event:e1'),
        t('user:bob', 'attendee', 'event:e1'),
        t('organization:acme#member', 'reader', 'calendar:company'),
        t('user:alice', 'owner', 'addressbook:ab'),
      ],
    });
  });

  afterAll(async () => {
    await fga.deleteStore();
  });

  it('lets everybody read a public channel but only its roster post, and keeps a private one private', async () => {
    expect(await can('carol', 'member', 'channel:general')).toBe(true);
    expect(await can('carol', 'poster', 'channel:general')).toBe(false);
    expect(await can('alice', 'poster', 'channel:priv')).toBe(true);
    expect(await can('carol', 'member', 'channel:priv')).toBe(false);
    expect(await can('alice', 'viewer', 'message:m1')).toBe(true);
    expect(await can('carol', 'viewer', 'message:m1')).toBe(false);
  });

  it('gives a guest one channel and its messages, and no Drive', async () => {
    expect(await can('gus', 'member', 'channel:priv')).toBe(true);
    expect(await can('gus', 'poster', 'channel:priv')).toBe(true);
    expect(await can('gus', 'viewer', 'message:m1')).toBe(true);
    expect(await can('gus', 'member', 'channel:general')).toBe(false);
    expect(await can('alice', 'can_edit', 'folder:channel-files')).toBe(true);
    expect(await can('gus', 'viewer', 'folder:channel-files')).toBe(false);
  });

  it('shows a conversation and its calls to the participants only', async () => {
    expect(await can('bob', 'viewer', 'conversation:d1')).toBe(true);
    expect(await can('carol', 'viewer', 'conversation:d1')).toBe(false);
    expect(await can('alice', 'viewer', 'call:c2')).toBe(true);
    expect(await can('carol', 'viewer', 'call:c2')).toBe(false);
    expect(await can('bob', 'viewer', 'call:c1')).toBe(true);
    expect(await can('alice', 'viewer', 'call:c1')).toBe(true);
    expect(await can('carol', 'viewer', 'call:c1')).toBe(false);
  });

  it('sees a task through its project, its people, and nothing else', async () => {
    expect(await can('alice', 'can_edit', 'task:t1')).toBe(true);
    expect(await can('carol', 'viewer', 'task:t1')).toBe(true);
    expect(await can('carol', 'can_edit', 'task:t1')).toBe(true);
    expect(await can('carol', 'viewer', 'task:t2')).toBe(true);
    expect(await can('alice', 'viewer', 'task:t2')).toBe(false);
    expect(await can('alice', 'viewer', 'task:t3')).toBe(true);
    expect(await can('bob', 'viewer', 'task:t3')).toBe(false);
    expect(await can('alice', 'can_edit', 'folder:project-files')).toBe(true);
    expect(await can('carol', 'viewer', 'folder:project-files')).toBe(false);
  });

  it('gives a space four levels by group, and a page takes its space', async () => {
    expect(await can('alice', 'can_edit', 'page:p1')).toBe(true);
    expect(await can('alice', 'can_admin', 'page:p1')).toBe(false);
    expect(await can('bob', 'can_admin', 'page:p1')).toBe(true);
    expect(await can('carol', 'viewer', 'page:p1')).toBe(false);
    expect(await can('carol', 'viewer', 'page:p0')).toBe(true);
    expect(await can('carol', 'can_comment', 'page:p0')).toBe(false);
    expect(await can('carol', 'can_edit', 'page:p2')).toBe(true);
    expect(await can('alice', 'viewer', 'page:p2')).toBe(false);
    expect(await can('alice', 'can_edit', 'folder:space-files')).toBe(true);
    expect(await can('carol', 'viewer', 'folder:space-files')).toBe(false);
  });

  it('opens a mailbox to its owner, its managers and members, an admin excluded', async () => {
    expect(await can('alice', 'viewer', 'mailbox:alice')).toBe(true);
    expect(await can('bob', 'viewer', 'mailbox:alice')).toBe(false);
    expect(await can('root', 'viewer', 'mailbox:alice')).toBe(false);
    expect(await can('bob', 'viewer', 'mailthread:th1')).toBe(true);
    expect(await can('alice', 'viewer', 'mailthread:th1')).toBe(true);
    expect(await can('carol', 'viewer', 'mailthread:th1')).toBe(false);
    expect(await can('alice', 'viewer', 'folder:mail-files')).toBe(true);
    expect(await can('carol', 'viewer', 'folder:mail-files')).toBe(false);
  });

  it('shows an event to its calendar, its organizer and its invitees', async () => {
    expect(await can('alice', 'can_edit', 'event:e1')).toBe(true);
    expect(await can('bob', 'viewer', 'event:e1')).toBe(true);
    expect(await can('bob', 'can_edit', 'event:e1')).toBe(false);
    expect(await can('carol', 'viewer', 'event:e1')).toBe(false);
    expect(await can('carol', 'viewer', 'calendar:company')).toBe(true);
    expect(await can('carol', 'can_edit', 'calendar:company')).toBe(false);
    expect(await can('alice', 'can_edit', 'addressbook:ab')).toBe(true);
    expect(await can('bob', 'viewer', 'addressbook:ab')).toBe(false);
  });
});

// Phase 3: the CRM's team visibility and explicit sharing, a signature request, an expense report, and
// Drive's new commenter level. Docs adds nothing: it checks Drive's file relations.
describe('the authorization model, phase 3', () => {
  let fga: OpenFgaClient;
  const can = async (user: string, relation: string, object: string) =>
    (await fga.check({ user: `user:${user}`, relation, object })).allowed === true;

  beforeAll(async () => {
    const admin = new OpenFgaClient({ apiUrl: URL });
    const { id } = await admin.createStore({ name: `model-test-p3-${randomBytes(4).toString('hex')}` });
    fga = new OpenFgaClient({ apiUrl: URL, storeId: id });
    await fga.writeAuthorizationModel(MODEL);
    const t = (user: string, relation: string, object: string) => ({ user, relation, object });
    await fga.write({
      writes: [
        ...['alice', 'bob', 'carol', 'dave', 'erin', 'fred'].map((u) =>
          t(`user:${u}`, 'member', 'organization:acme'),
        ),
        t('user:alice', 'member', 'team:sales'),
        t('user:bob', 'member', 'team:sales'),
        t('user:carol', 'member', 'team:ops'),
        t('user:dave', 'member', 'team:other'),
        t('user:erin', 'crm_admin', 'organization:acme'),
        // CRM: the sales group edits, the ops group only reads, the other group has no CRM role at all
        t('team:sales#member', 'reader', 'crmteam:sales'),
        t('team:sales#member', 'editor', 'crmteam:sales'),
        t('team:ops#member', 'reader', 'crmteam:ops'),
        t('crmteam:sales', 'team', 'account:acme-co'),
        t('organization:acme', 'org', 'account:acme-co'),
        t('user:alice', 'owner', 'account:acme-co'),
        t('account:acme-co', 'account', 'opportunity:o1'),
        t('organization:acme', 'org', 'opportunity:o1'),
        t('account:acme-co', 'account', 'contact:c1'),
        t('organization:acme', 'org', 'contact:c1'),
        // a contact and a lead with no account follow their team
        t('crmteam:sales', 'team', 'contact:c2'),
        t('crmteam:sales', 'team', 'lead:l1'),
        t('organization:acme', 'org', 'lead:l1'),
        // an account shared with one person and with a group, explicitly
        t('crmteam:sales', 'team', 'account:shared-co'),
        t('organization:acme', 'org', 'account:shared-co'),
        t('user:dave', 'reader', 'account:shared-co'),
        t('team:ops#member', 'editor', 'account:shared-co'),
        // Sign
        t('organization:acme', 'org', 'signrequest:s1'),
        t('user:alice', 'sender', 'signrequest:s1'),
        t('user:bob', 'signer', 'signrequest:s1'),
        t('user:carol', 'reviewer', 'signrequest:s1'),
        t('user:dave', 'copy', 'signrequest:s1'),
        t('user:root', 'admin', 'organization:acme'),
        // Expenses
        t('user:fred', 'accountant', 'organization:acme'),
        t('user:erin', 'finance', 'organization:acme'),
        t('organization:acme', 'org', 'report:r1'),
        t('user:alice', 'owner', 'report:r1'),
        t('user:bob', 'approver', 'report:r1'),
        t('report:r1', 'report', 'expense:x1'),
        t('user:alice', 'owner', 'expense:x1'),
        t('user:alice', 'owner', 'expense:x2'),
        // Drive commenter
        t('user:alice', 'owner', 'folder:docs'),
        t('team:ops#member', 'commenter', 'folder:docs'),
        t('folder:docs', 'parent', 'file:doc1'),
        t('user:dave', 'commenter', 'file:doc2'),
      ],
    });
  });

  afterAll(async () => {
    await fga.deleteStore();
  });

  it('shows an account to its team, edits it only for a team that edits, and hides it from others', async () => {
    expect(await can('alice', 'can_edit', 'account:acme-co')).toBe(true);
    expect(await can('bob', 'viewer', 'account:acme-co')).toBe(true);
    expect(await can('bob', 'can_edit', 'account:acme-co')).toBe(true);
    expect(await can('carol', 'viewer', 'account:acme-co')).toBe(false);
    expect(await can('dave', 'viewer', 'account:acme-co')).toBe(false);
    expect(await can('erin', 'can_edit', 'account:acme-co')).toBe(true);
  });

  it('applies a change of the team role at once, with no tuple per record', async () => {
    // The ops group becomes the owner team's reader: one tuple on the crmteam.
    await fga.write({ writes: [{ user: 'team:ops#member', relation: 'reader', object: 'crmteam:sales' }] });
    expect(await can('carol', 'viewer', 'account:acme-co')).toBe(true);
    expect(await can('carol', 'can_edit', 'account:acme-co')).toBe(false);
    await fga.write({ deletes: [{ user: 'team:ops#member', relation: 'reader', object: 'crmteam:sales' }] });
    expect(await can('carol', 'viewer', 'account:acme-co')).toBe(false);
  });

  it('makes contacts and opportunities follow their account, and a lead its team', async () => {
    for (const obj of ['opportunity:o1', 'contact:c1']) {
      expect(await can('bob', 'viewer', obj)).toBe(true);
      expect(await can('carol', 'viewer', obj)).toBe(false);
    }
    expect(await can('bob', 'can_edit', 'contact:c2')).toBe(true);
    expect(await can('carol', 'viewer', 'contact:c2')).toBe(false);
    expect(await can('bob', 'viewer', 'lead:l1')).toBe(true);
    expect(await can('dave', 'viewer', 'lead:l1')).toBe(false);
  });

  it('shares an account explicitly with a person (read) and a group (edit), contacts included', async () => {
    expect(await can('dave', 'viewer', 'account:shared-co')).toBe(true);
    expect(await can('dave', 'can_edit', 'account:shared-co')).toBe(false);
    expect(await can('carol', 'can_edit', 'account:shared-co')).toBe(true);
    await fga.write({
      writes: [{ user: 'account:shared-co', relation: 'account', object: 'opportunity:o2' }],
    });
    expect(await can('dave', 'viewer', 'opportunity:o2')).toBe(true);
    expect(await can('carol', 'can_edit', 'opportunity:o2')).toBe(true);
  });

  it('lets the sender manage a signature request and its people see it, an outsider not', async () => {
    for (const who of ['alice', 'bob', 'carol', 'dave', 'root'])
      expect(await can(who, 'viewer', 'signrequest:s1')).toBe(true);
    expect(await can('erin', 'viewer', 'signrequest:s1')).toBe(false);
    expect(await can('alice', 'can_manage', 'signrequest:s1')).toBe(true);
    expect(await can('bob', 'can_manage', 'signrequest:s1')).toBe(false);
    expect(await can('root', 'can_manage', 'signrequest:s1')).toBe(false);
  });

  it('shows an expense report to its owner, approver, accounting and finance, and only they act', async () => {
    for (const who of ['alice', 'bob', 'fred', 'erin'])
      expect(await can(who, 'viewer', 'report:r1')).toBe(true);
    expect(await can('carol', 'viewer', 'report:r1')).toBe(false);
    expect(await can('bob', 'can_approve', 'report:r1')).toBe(true);
    expect(await can('alice', 'can_approve', 'report:r1')).toBe(false);
    expect(await can('fred', 'can_reimburse', 'report:r1')).toBe(true);
    expect(await can('erin', 'can_reimburse', 'report:r1')).toBe(false);
  });

  it('keeps an expense outside a report private to its owner', async () => {
    expect(await can('alice', 'viewer', 'expense:x2')).toBe(true);
    expect(await can('bob', 'viewer', 'expense:x2')).toBe(false);
    expect(await can('fred', 'viewer', 'expense:x2')).toBe(false);
    expect(await can('bob', 'viewer', 'expense:x1')).toBe(true);
    expect(await can('fred', 'viewer', 'expense:x1')).toBe(true);
  });

  it('gives Drive a commenter level: read and comment, never edit, inherited down a folder', async () => {
    expect(await can('carol', 'can_comment', 'file:doc1')).toBe(true);
    expect(await can('carol', 'viewer', 'file:doc1')).toBe(true);
    expect(await can('carol', 'can_edit', 'file:doc1')).toBe(false);
    expect(await can('dave', 'can_comment', 'file:doc2')).toBe(true);
    expect(await can('dave', 'can_edit', 'file:doc2')).toBe(false);
    expect(await can('alice', 'can_comment', 'file:doc1')).toBe(true);
    expect(await can('bob', 'can_comment', 'file:doc1')).toBe(false);
  });
});
