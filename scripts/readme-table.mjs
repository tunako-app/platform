// Prints the dependency table of the README, from the app manifest. `--check` fails (exit 1) when the
// table between the two markers of README.md is not exactly this output, so the two cannot drift.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_IDS, APPS } from '@tunako/contracts/apps';

const list = (ids) => (ids.length ? ids.map((id) => `\`${id}\``).join(', ') : '-');

export function table() {
  const rows = APP_IDS.map((id) => {
    const { name, family, requires, uses } = APPS[id];
    return `| ${name} | ${family} | ${list(requires)} | ${list(uses)} |`;
  });
  return ['| App | Family | Requires | Uses |', '| --- | --- | --- | --- |', ...rows].join('\n');
}

const START = '<!-- apps-table:start -->';
const END = '<!-- apps-table:end -->';

export function tableInReadme(readme) {
  const from = readme.indexOf(START);
  const to = readme.indexOf(END);
  if (from === -1 || to === -1) return undefined;
  return readme.slice(from + START.length, to).trim();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.argv.includes('--check')) {
    console.log(table());
  } else {
    const readme = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'README.md'), 'utf8');
    if (tableInReadme(readme) !== table()) {
      console.error('README.md app table is out of date. Run: node scripts/readme-table.mjs');
      process.exit(1);
    }
    console.log('README.md app table matches the manifest.');
  }
}
