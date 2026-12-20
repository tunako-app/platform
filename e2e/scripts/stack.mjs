// What up.mjs, down.mjs and the tests share: where things are, and the state file of the current run.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const e2eDir = join(dirname(fileURLToPath(import.meta.url)), '..');
export const platformDir = resolve(e2eDir, '..');
export const runDir = join(e2eDir, '.run');
export const stateFile = join(runDir, 'state.json');

const env = process.env;

/** Each app and where it runs. Paths come from env, defaults are the sibling checkouts. */
export const services = {
  id: { port: 5100, dir: resolve(env.ID_DIR ?? join(platformDir, '..', 'id')) },
  people: { port: 5113, dir: resolve(env.PEOPLE_DIR ?? join(platformDir, '..', 'people')) },
  drive: { port: 5103, dir: resolve(env.DRIVE_DIR ?? join(platformDir, '..', 'drive')) },
  home: { port: 5111, dir: resolve(env.HOME_DIR ?? join(platformDir, '..', 'home')) },
  hub: { port: 5104, dir: resolve(env.HUB_DIR ?? join(platformDir, 'services', 'hub')) },
  // Phase 2. Chat and Mail also need an engine each (LiveKit, Stalwart): `up` checks they run.
  chat: { port: 5101, dir: resolve(env.CHAT_DIR ?? join(platformDir, '..', 'chat')) },
  tasks: { port: 5102, dir: resolve(env.TASKS_DIR ?? join(platformDir, '..', 'tasks')) },
  mail: { port: 5105, dir: resolve(env.MAIL_DIR ?? join(platformDir, '..', 'mail')) },
  notes: { port: 5109, dir: resolve(env.NOTES_DIR ?? join(platformDir, '..', 'notes')) },
  // Phase 3. Docs needs Collabora and Sign its sealer: `up` checks they run. Drive needs Tesseract to read receipts.
  crm: { port: 5106, dir: resolve(env.CRM_DIR ?? join(platformDir, '..', 'crm')) },
  docs: { port: 5108, dir: resolve(env.DOCS_DIR ?? join(platformDir, '..', 'docs')) },
  expenses: { port: 5112, dir: resolve(env.EXPENSES_DIR ?? join(platformDir, '..', 'expenses')) },
  sign: { port: 5115, dir: resolve(env.SIGN_DIR ?? join(platformDir, '..', 'sign')) },
};

/** The apps `TUNAKO_APPS` enables, in the order they are started (the hub is a service, not an app). */
export const appIds = [
  'id',
  'home',
  'people',
  'drive',
  'chat',
  'tasks',
  'mail',
  'notes',
  'crm',
  'docs',
  'sign',
  'expenses',
];

/** The engines, where each app's own compose file or dev script puts them (see its README). */
export const engines = {
  collabora: env.COLLABORA_URL ?? 'http://127.0.0.1:5140',
  sealer: env.SEALER_URL ?? 'http://127.0.0.1:5150',
  livekit: env.LIVEKIT_HEALTH_URL ?? 'http://127.0.0.1:5134',
  stalwart: env.STALWART_URL ?? 'http://127.0.0.1:5190',
};

/** Where the shared stack listens (platform `npm run stack:services`). */
export const pgAdminUrl = env.E2E_PG_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres';

/**
 * Two fake HTTP servers (`scripts/fake-invoicerr.mjs`, `scripts/fake-register.mjs`) stand for Invoicerr and the public
 * company register, which are outside the suite. Each is started by `up` and keeps what it received for the tests.
 */
export const fakes = {
  invoicerr: { port: 5160, file: 'fake-invoicerr.mjs' },
  register: { port: 5161, file: 'fake-register.mjs' },
};

export const url = (app) => `http://localhost:${services[app].port}`;

export function readState() {
  if (!existsSync(stateFile)) throw new Error('no run in progress: start one with `npm run up`');
  return JSON.parse(readFileSync(stateFile, 'utf8'));
}

export function writeState(state) {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
}

/** The two fakes: plain Node servers, detached, pid kept in the state for `down`. `host` is where they listen. */
export function startFakes(state, logDir, host = '127.0.0.1') {
  for (const [name, f] of Object.entries(fakes)) {
    const log = join(logDir, `fake-${name}.log`);
    const fd = openSync(log, 'w');
    const child = spawn(process.execPath, [join(runDir, '..', 'scripts', f.file)], {
      env: { ...process.env, PORT: String(f.port), HOST: host },
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    child.unref();
    state.pids[`fake-${name}`] = child.pid;
    state.logs[`fake-${name}`] = log;
  }
  writeState(state);
}

export async function waitFake(state, name) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`http://127.0.0.1:${fakes[name].port}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`the fake ${name} did not start, see ${state.logs[`fake-${name}`]}`);
}
