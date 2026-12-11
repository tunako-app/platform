import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// Loads the BUILT package with a plain Node `require` by its name, the way a CommonJS app would (run
// `npm run build` first). It also proves a CommonJS package can load the ESM @tunako/contracts.
describe('the built @tunako/nest', () => {
  it('can be required by name and re-exports the contracts', () => {
    const nest = createRequire(__filename)('@tunako/nest');
    for (const name of ['TunakoModule', 'Apps', 'Outbox', 'Events', 'Fga', 'bootstrap', 'AuthGuard']) {
      expect(nest[name], name).toBeDefined();
    }
    expect(nest.resolveApps(['sign']).enabled).toEqual(['drive', 'home', 'id', 'sign']);
  });
});
