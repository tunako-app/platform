// Copies the Recif tokens and fonts from a checkout of tunako-app/brand into src/.
// Usage: node scripts/sync-brand.mjs [path of the brand checkout] (default ../../../brand).
// The only change made to tokens.css is the fonts path: the brand keeps them in ../fonts, we keep
// them next to the CSS so the package is self-contained.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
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
console.log(`synced tokens and fonts from ${brand}`);
