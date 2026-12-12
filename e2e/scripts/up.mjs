// Starts the whole suite from the sibling checkouts, for one fresh organisation:
// its own databases, its own NATS stream, one shared TUNAKO_APPS. Prints where each log is.
// The shared services (PostgreSQL, NATS, OpenFGA, Meilisearch) must already run:
// `npm run stack:services && npm run seed` in the platform repository.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { pgAdminUrl, runDir, services, stateFile, url, writeState } from './stack.mjs';

if (existsSync(stateFile)) {
  console.error('a run is already up (e2e/.run/state.json): `npm run down` first');
  process.exit(1);
}

const run = Date.now().toString(36);
const org = `e2e${run}`;
const apps = ['id', 'home', 'people', 'drive', 'hub'];
const dbName = (app) => `e2e_${run}_${app}`;
const dbUrl = (app) => `${pgAdminUrl.replace(/\/[^/]*$/, '')}/${dbName(app)}`;
const logDir = join(runDir, 'logs');
mkdirSync(logDir, { recursive: true });

const state = {
  run,
  org,
  startedAt: new Date().toISOString(),
  urls: Object.fromEntries(Object.keys(services).map((app) => [app, url(app)])),
  logs: {},
  pids: {},
  databases: apps.map(dbName),
  admin: { id: 'admin', name: 'Alice Admin', email: `alice@${org}.test` },
};
writeState(state);

// The same values for every service. OIDC_ISSUER is what ID signs as, the JWKS is where the others read its keys.
const common = {
  ...process.env,
  TUNAKO_ORG: org,
  TUNAKO_APPS: 'id,home,people,drive',
  OIDC_ISSUER: url('id'),
  OIDC_JWKS_URL: `${url('id')}/jwks`,
  NATS_STREAM: `E2E${run.toUpperCase()}`,
  NATS_SUBJECT_PREFIX: `e2e${run}`,
  ID_ORG_NAME: 'Acme E2E',
  ID_ADMIN_ID: state.admin.id,
  ID_ADMIN_NAME: state.admin.name,
  ID_ADMIN_EMAIL: state.admin.email,
  OIDC_ALLOW_PRIVATE_FETCH: '1',
  ID_TICK_MS: '5000',
  PEOPLE_JOBS: 'off',
};
for (const app of Object.keys(services)) common[`APP_URL_${app.toUpperCase()}`] = url(app);

const envFor = (app) => ({ ...common, PORT: String(services[app].port), DATABASE_URL: dbUrl(app) });

// What the tests need to run ID's CLI (`enrol`) against this organisation.
const idEnv = envFor('id');
state.cli = {
  cwd: services.id.dir,
  env: Object.fromEntries(
    [
      'TUNAKO_ORG',
      'TUNAKO_APPS',
      'OIDC_ISSUER',
      'DATABASE_URL',
      'NATS_STREAM',
      'NATS_SUBJECT_PREFIX',
      'ID_ORG_NAME',
    ].map((k) => [k, idEnv[k]]),
  ),
};
writeState(state);

const admin = new pg.Client({ connectionString: pgAdminUrl });
await admin.connect();
for (const app of apps) await admin.query(`CREATE DATABASE "${dbName(app)}"`);
await admin.end();

async function waitHealth(app) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${url(app)}/api/health`);
      if (res.ok) return;
    } catch {}
    if (state.pids[app] && !alive(state.pids[app])) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${app} did not become healthy, see ${state.logs[app]}`);
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function start(app, args = ['dist/main.js']) {
  for (const file of ['dist/main.js', 'web/dist/index.html']) {
    if (app !== 'hub' && !existsSync(join(services[app].dir, file))) {
      throw new Error(`${services[app].dir}/${file} is missing: build ${app} first (npm run build)`);
    }
  }
  const log = join(logDir, `${app}.log`);
  const fd = openSync(log, 'w');
  const child = spawn(process.execPath, args, {
    cwd: services[app].dir,
    env: envFor(app),
    detached: true,
    stdio: ['ignore', fd, fd],
  });
  child.unref();
  state.pids[app] = child.pid;
  state.logs[app] = log;
  writeState(state);
}

try {
  // ID first. The admin is the only account made by hand: the CLI prints the one-time passkey link.
  const boot = spawnSync(process.execPath, ['dist/cli.js', 'bootstrap-admin'], {
    cwd: services.id.dir,
    env: envFor('id'),
    encoding: 'utf8',
  });
  if (boot.status !== 0) throw new Error(`bootstrap-admin failed: ${boot.stderr || boot.stdout}`);
  const link = boot.stdout.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error(`bootstrap-admin printed no link: ${boot.stdout}`);
  state.admin.enrolUrl = link;
  writeState(state);

  start('id');
  await waitHealth('id');
  // Drive reads its S3 keys from its own .env.dev (the same file `npm start` loads).
  start('drive', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  for (const app of ['hub', 'people', 'home']) start(app);
  await Promise.all(['drive', 'hub', 'people', 'home'].map(waitHealth));
} catch (err) {
  console.error(err.message);
  spawnSync(process.execPath, [join(runDir, '..', 'scripts', 'down.mjs')], { stdio: 'inherit' });
  process.exit(1);
}

console.log(`organisation ${org}, all services healthy`);
for (const app of Object.keys(state.logs))
  console.log(`  ${app.padEnd(7)} ${url(app)}  log: ${state.logs[app]}`);
console.log(`  admin passkey link: ${state.admin.enrolUrl}`);
