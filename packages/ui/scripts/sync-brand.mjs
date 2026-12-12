// Copies the Recif tokens, fonts and logo marks from a checkout of tunako-app/brand into src/.
// Usage: node scripts/sync-brand.mjs [path of the brand checkout] (default ../../../brand).
// The only change made to tokens.css is the fonts path: the brand keeps them in ../fonts, we keep
// them next to the CSS so the package is self-contained.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const brand = process.argv[2] ?? join(import.meta.dirname, '..', '..', '..', '..', 'brand');
const src = join(import.meta.dirname, '..', 'src');

cpSync(join(brand, 'fonts'), join(src, 'fonts'), { recursive: true });
cpSync(join(brand, 'tokens', 'tokens.json'), join(src, 'tokens.json'));
const css = readFileSync(join(brand, 'tokens', 'tokens.css'), 'utf8').replaceAll(
  'url("../fonts/',
  'url("./fonts/',
);
writeFileSync(join(src, 'tokens.css'), css);

// The marks: the Tunako sign and the sixteen app signs, byte for byte (light, dark, ink, icon tile).
// The wordmark, the "full" lockups and the foam variant are not shipped: the bar needs signs only.
const marks = join(src, 'marks');
rmSync(marks, { recursive: true, force: true });
mkdirSync(marks, { recursive: true });
const kinds = ['mark', 'mark-dark', 'mark-ink', 'icon'];
for (const kind of kinds)
  cpSync(join(brand, 'logos', `tunako-${kind}.svg`), join(marks, `tunako-${kind}.svg`));
const apps = readdirSync(join(brand, 'logos', 'apps'));
for (const file of apps) {
  if (kinds.some((kind) => file.endsWith(`-${kind}.svg`))) {
    cpSync(join(brand, 'logos', 'apps', file), join(marks, file));
  }
}
console.log(`synced tokens, fonts and marks from ${brand}`);
