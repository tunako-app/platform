import { randomBytes } from 'node:crypto';
import { OpenFgaClient } from '@openfga/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Fga } from '../src/fga';

const URL = process.env.TEST_OPENFGA_URL ?? 'http://127.0.0.1:5180';
const FILE = (id: string) => `urn:tunako:acme:drive:file:${id}`;

// The smallest model the kit's `viewer` convention needs.
const model = {
  schema_version: '1.1',
  type_definitions: [
    { type: 'user' },
    {
      type: 'file',
      relations: { viewer: { this: {} } },
      metadata: { relations: { viewer: { directly_related_user_types: [{ type: 'user' }] } } },
    },
  ],
};

describe('Fga (real OpenFGA)', () => {
  const storeName = `kit-test-${randomBytes(4).toString('hex')}`;
  let fga: Fga;
  let storeId: string;

  beforeAll(async () => {
    const admin = new OpenFgaClient({ apiUrl: URL });
    storeId = (await admin.createStore({ name: storeName })).id;
    const scoped = new OpenFgaClient({ apiUrl: URL, storeId });
    await scoped.writeAuthorizationModel(model as never);
    fga = new Fga(
      loadConfig({
        app: 'drive',
        migrationsDir: '/x',
        overrides: { openfgaUrl: URL, openfgaStoreName: storeName, fgaWaitMs: 5000 },
      }),
    );
    await fga.write([{ user: 'user:alice', relation: 'viewer', object: 'file:f1' }]);
  });

  afterAll(async () => {
    await new OpenFgaClient({ apiUrl: URL, storeId }).deleteStore();
  });

  it('answers canView from a URN', async () => {
    expect(await fga.canView('alice', FILE('f1'))).toBe(true);
    expect(await fga.canView('bob', FILE('f1'))).toBe(false);
    expect(await fga.canView('alice', 'not-a-urn')).toBe(false);
  });

  it('keeps only the URNs the user may view, in order', async () => {
    await fga.write([{ user: 'user:alice', relation: 'viewer', object: 'file:f3' }]);
    expect(await fga.filterViewable('alice', [FILE('f3'), FILE('f2'), FILE('f1'), 'junk'])).toEqual([
      FILE('f3'),
      FILE('f1'),
    ]);
  });

  it('writes and deletes idempotently', async () => {
    const t = { user: 'user:carol', relation: 'viewer', object: 'file:f9' };
    await fga.write([t]);
    await fga.write([t]);
    expect(await fga.listObjects('user:carol', 'viewer', 'file')).toEqual(['f9']);
    await fga.delete([t]);
    await fga.delete([t]);
    expect(await fga.listObjects('user:carol', 'viewer', 'file')).toEqual([]);
  });
});
