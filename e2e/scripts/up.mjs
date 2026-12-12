// Starts the whole suite from the sibling checkouts, for one fresh organisation:
// its own databases, its own NATS stream, one shared TUNAKO_APPS. Prints where each log is.
// The shared services (PostgreSQL, NATS, OpenFGA, Meilisearch) must already run:
// `npm run stack:services && npm run seed` in the platform repository.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { appIds, engines, pgAdminUrl, runDir, services, stateFile, url, writeState } from './stack.mjs';

if (existsSync(stateFile)) {
  console.error('a run is already up (e2e/.run/state.json): `npm run down` first');
  process.exit(1);
}

/** KEY=value lines of an app's own `.env.dev` (made by its `npm run dev:env`). */
function devEnv(app) {
  const file = join(services[app].dir, '.env.dev');
  if (!existsSync(file)) return {};
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
}

/**
 * Chat needs LiveKit and Mail needs Stalwart, each started by the app's own compose.dev.yaml. Say which one is
 * missing and how to start it, before any database is made.
 */
async function checkEngines() {
  const problems = [];
  const up = async (u) => {
    try {
      return (await fetch(u, { signal: AbortSignal.timeout(3000) })).ok;
    } catch {
      return false;
    }
  };
  // LiveKit answers `OK` on its signalling port.
  if (!(await up(engines.livekit)) || !devEnv('chat').LIVEKIT_API_KEY) {
    problems.push(
      `LiveKit is not running (${engines.livekit}) or chat/.env.dev is missing. In ${services.chat.dir}: ` +
        'npm run dev:env && docker compose -f compose.dev.yaml up -d',
    );
  }
  if (!(await up(`${engines.stalwart}/healthz/live`)) || !devEnv('mail').STALWART_ADMIN_PASSWORD) {
    problems.push(
      `Stalwart is not running (${engines.stalwart}) or mail/.env.dev is missing. In ${services.mail.dir}: ` +
        'npm run dev:env && docker compose --env-file .env.dev -f compose.dev.yaml up -d && npm run dev:stalwart',
    );
  }
  if (problems.length) {
    console.error(`engines missing:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
}
await checkEngines();

const run = Date.now().toString(36);
const org = `e2e${run}`;
const apps = [...appIds, 'hub'];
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
  TUNAKO_APPS: appIds.join(','),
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

const envFor = (app) => ({
  ...common,
  PORT: String(services[app].port),
  DATABASE_URL: dbUrl(app),
  // Chat signs LiveKit tokens, Mail signs in to Stalwart: the secrets each app's own dev env made.
  // LiveKit runs in a container and tells Chat who joined a call through the host's address: Chat listens on every
  // interface for that (its default is the loopback only).
  // Notes writes a page back a moment after the last keystroke, and tells the others (the search) at most once a minute
  // per page: both shortened, so that a test need not wait for them.
  ...(app === 'notes' ? { COLLAB_DEBOUNCE_MS: '300', PAGE_EVENT_SECONDS: '2' } : {}),
  ...(app === 'chat' ? { ...devEnv('chat'), HOST: '0.0.0.0' } : {}),
  ...(app === 'mail' ? { ...devEnv('mail'), MAIL_JOBS: 'on' } : {}),
});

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

/**
 * Mail makes a mailbox only on a domain ID owns and verified, and where mail is on. Proving ownership is a DNS
 * record, which a test cannot publish: the domain row is written as verified in this run's own ID database
 * (the one shortcut), then the administrator turns mail on for it through Mail's own API, as in the admin screen.
 */
async function enableMail() {
  const domain = `${org}.test`;
  state.mailDomain = domain;
  writeState(state);
  const db = new pg.Client({ connectionString: dbUrl('id') });
  await db.connect();
  await db.query(
    `INSERT INTO domains (id, name, status, verification_value, is_primary, verified_at)
     VALUES ($1, $2, 'verified', 'e2e', true, now())`,
    [`dom${run}`, domain],
  );
  await db.end();
  const token = spawnSync(process.execPath, ['dist/cli.js', 'token', state.admin.id], {
    cwd: services.id.dir,
    env: { ...envFor('id'), ID_SEED_DEMO: '1' },
    encoding: 'utf8',
  });
  if (token.status !== 0) throw new Error(`no token for the admin: ${token.stderr || token.stdout}`);
  const res = await fetch(`${url('mail')}/api/admin/domains/${domain}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token.stdout.trim()}` },
    body: JSON.stringify({ mailEnabled: true, primary: true }),
  });
  if (!res.ok) throw new Error(`Mail refused the domain ${domain}: ${res.status} ${await res.text()}`);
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
  for (const app of ['hub', 'people', 'home', 'tasks', 'notes']) start(app);
  start('chat', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  start('mail', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  await Promise.all(['drive', 'hub', 'people', 'home', 'tasks', 'notes', 'chat', 'mail'].map(waitHealth));
  await enableMail();
} catch (err) {
  console.error(err.message);
  spawnSync(process.execPath, [join(runDir, '..', 'scripts', 'down.mjs')], { stdio: 'inherit' });
  process.exit(1);
}

console.log(`organisation ${org}, all services healthy`);
for (const app of Object.keys(state.logs))
  console.log(`  ${app.padEnd(7)} ${url(app)}  log: ${state.logs[app]}`);
console.log(`  admin passkey link: ${state.admin.enrolUrl}`);
