// What up.mjs, down.mjs and the tests share: where things are, and the state file of the current run.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
};

/** Where the shared stack listens (platform `npm run stack:services`). */
export const pgAdminUrl = env.E2E_PG_URL ?? 'postgres://postgres@127.0.0.1:5132/postgres';

export const url = (app) => `http://localhost:${services[app].port}`;

export function readState() {
  if (!existsSync(stateFile)) throw new Error('no run in progress: start one with `npm run up`');
  return JSON.parse(readFileSync(stateFile, 'utf8'));
}

export function writeState(state) {
  mkdirSync(runDir, { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
}
