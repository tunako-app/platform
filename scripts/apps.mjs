// Chooses which apps the local stack runs: `node scripts/apps.mjs list | enable <app> | disable <app>`.
// It reads and writes stack/.env, keeping TUNAKO_APPS (what the services boot with) and COMPOSE_PROFILES
// (what compose starts) equal. The rules (requires cascade, id and home always on) live in @tunako/contracts/apps.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import {
  ALWAYS_ON,
  APP_IDS,
  APPS,
  appsFromEnv,
  disableApp,
  isAppId,
  resolveApps,
} from '@tunako/contracts/apps';

const here = dirname(fileURLToPath(import.meta.url));
const defaultEnvFile = join(here, '..', 'stack', '.env');

const names = (ids) => ids.join(', ');

/** The enabled apps written in an .env text. No TUNAKO_APPS line, or a blank one, means only the always-on apps: the stack's own default (compose.yaml). */
export function readEnabled(envText) {
  const line = envText.split('\n').find((l) => l.startsWith('TUNAKO_APPS='));
  return appsFromEnv(line?.slice('TUNAKO_APPS='.length) || 'id').enabled;
}

/** The .env text with TUNAKO_APPS and COMPOSE_PROFILES set to `enabled`; every other line is kept. */
export function writeEnabled(envText, enabled) {
  const value = enabled.join(',');
  let lines = envText.split('\n').filter((l) => l !== '');
  for (const key of ['TUNAKO_APPS', 'COMPOSE_PROFILES']) {
    const line = `${key}=${value}`;
    const at = lines.findIndex((l) => l.startsWith(`${key}=`));
    lines = at === -1 ? [...lines, line] : lines.with(at, line);
  }
  return `${lines.join('\n')}\n`;
}

/** What `enable` or `disable` would do: the new set, the other apps it drags along, and the sentence. */
export function plan(action, enabled, app) {
  if (action === 'enable') {
    if (enabled.includes(app)) return { enabled, others: [], text: `${app} is already on.` };
    const result = resolveApps([...enabled, app]);
    const others = result.added.filter((id) => id !== app);
    const text = others.length ? `Enabling ${app} also enables: ${names(others)}.` : `Enabling ${app}.`;
    return { enabled: result.enabled, others, text };
  }
  if (!enabled.includes(app)) return { enabled, others: [], text: `${app} is already off.` };
  const result = disableApp(enabled, app);
  const others = result.alsoDisabled;
  const text = others.length ? `Disabling ${app} also disables: ${names(others)}.` : `Disabling ${app}.`;
  return { enabled: result.enabled, others, text };
}

/** One line per app: on or off, then what it requires and what it only uses. */
export function listLines(enabled) {
  const width = Math.max(...APP_IDS.map((id) => id.length));
  return APP_IDS.map((id) => {
    const { requires, uses } = APPS[id];
    const state = enabled.includes(id) ? 'on ' : 'off';
    return `${state}  ${id.padEnd(width)}  requires: ${requires.length ? names(requires) : '-'}  uses: ${uses.length ? names(uses) : '-'}`;
  });
}

async function confirm(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} [y/N] `);
  rl.close();
  return answer.trim().toLowerCase() === 'y';
}

export async function run(argv, { envFile = defaultEnvFile, ask = confirm, out = console.log } = {}) {
  const flags = argv.filter((a) => a.startsWith('--'));
  const [command, app] = argv.filter((a) => !a.startsWith('--'));
  const envText = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  const enabled = readEnabled(envText);

  if (command === 'list') {
    for (const line of listLines(enabled)) out(line);
    return 0;
  }
  if (command !== 'enable' && command !== 'disable') {
    out('Usage: node scripts/apps.mjs list | enable <app> | disable <app> [--yes]');
    return 1;
  }
  if (!app || !isAppId(app)) {
    out(`Unknown app "${app ?? ''}". Apps: ${names(APP_IDS)}`);
    return 1;
  }
  if (command === 'disable' && ALWAYS_ON.includes(app)) {
    out(`${app} is always on and cannot be disabled.`);
    return 1;
  }

  const change = plan(command, enabled, app);
  out(change.text);
  if (change.enabled === enabled) return 0;
  // Only a change that reaches beyond the app you named needs a yes.
  if (change.others.length && !flags.includes('--yes') && !(await ask('Continue?'))) {
    out('Nothing changed.');
    return 1;
  }
  writeFileSync(envFile, writeEnabled(envText, change.enabled));
  out(`Now on: ${names(change.enabled)}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await run(process.argv.slice(2), {
    envFile: process.env.TUNAKO_ENV_FILE ?? defaultEnvFile,
  });
}
