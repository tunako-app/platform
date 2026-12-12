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
