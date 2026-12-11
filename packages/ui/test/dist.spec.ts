import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Resolves through the package's own `exports`, the way another workspace would.
const resolve = (path: string) => fileURLToPath(import.meta.resolve(`@tunako/ui/${path}`));

describe('the built package', () => {
  it('ships every font the tokens refer to', () => {
    const tokens = resolve('tokens.css');
    const fonts = [...readFileSync(tokens, 'utf8').matchAll(/url\("\.\/fonts\/([^"]+)"\)/g)].map((m) => m[1]);
    expect(fonts.length).toBeGreaterThan(0);
    for (const f of fonts) expect(existsSync(resolve(`fonts/${f}`)), f).toBe(true);
  });

  it('has the Recif tokens and the base classes', () => {
    expect(readFileSync(resolve('tokens.css'), 'utf8')).toContain('--corail');
    const styles = readFileSync(resolve('styles.css'), 'utf8');
    expect(styles).toContain('@import "./tokens.css"');
    for (const cls of ['.tk-btn', '.tk-input', '.tk-family-talk']) expect(styles).toContain(cls);
  });

  it('ships the tokens as JSON', () => {
    expect(JSON.parse(readFileSync(resolve('tokens.json'), 'utf8')).name).toBe('Tunako');
  });
});
