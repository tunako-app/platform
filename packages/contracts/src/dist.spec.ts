import { describe, expect, it } from 'vitest';

// Imports the BUILT package by its name, the way another workspace does (run `npm run build` first).
describe('the built @tunako/contracts', () => {
  it('exports the main entry and each subpath', async () => {
    const main = await import('@tunako/contracts');
    const apps = await import('@tunako/contracts/apps');
    const urn = await import('@tunako/contracts/urn');
    const wire = await import('@tunako/contracts/wire');
    expect(main.validateEvent).toBeTypeOf('function');
    expect(main.resolveApps).toBe(apps.resolveApps);
    expect(urn.parseUrn('urn:tunako:acme:drive:file:f1')?.app).toBe('drive');
    expect(wire.INBOX_CHANGED).toBe('inbox.changed');
  });

  it('keeps the browser subpaths free of Ajv', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['apps', 'urn', 'wire']) {
      const url = import.meta.resolve(`@tunako/contracts/${file}`);
      expect(readFileSync(new URL(url), 'utf8')).not.toMatch(/ajv/);
    }
  });
});
