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
});
