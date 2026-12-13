// Starts the whole suite from the sibling checkouts, for one fresh organisation:
// its own databases, its own NATS stream, one shared TUNAKO_APPS. Prints where each log is.
// The shared services (PostgreSQL, NATS, OpenFGA, Meilisearch) must already run:
// `npm run stack:services && npm run seed` in the platform repository.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import {
  appIds,
  engines,
  fakes,
  pgAdminUrl,
  runDir,
  services,
  stateFile,
  url,
  writeState,
} from './stack.mjs';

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
 * Chat needs LiveKit, Mail Stalwart, Docs Collabora, Sign its sealer, Drive Tesseract. Say which one is missing and
 * how to start it, before any database is made.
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
  // Docs edits in Collabora, which calls Docs back on the host's address.
  if (!(await up(`${engines.collabora}/hosting/discovery`))) {
    problems.push(
      `Collabora is not running (${engines.collabora}). In ${services.docs.dir}: ` +
        'npm run dev:engine (or: npm run dev:env && docker compose --env-file .env.dev -f compose.dev.yaml up -d --wait)',
    );
  }
  // Sign seals with pyHanko in a sidecar of its own.
  if (!(await up(`${engines.sealer}/health`)) || !devEnv('sign').SIGN_SECRET_KEY) {
    problems.push(
      `The Sign sealer is not running (${engines.sealer}) or sign/.env.dev is missing. In ${services.sign.dir}: ` +
        'python3 -m venv sealer/.venv && sealer/.venv/bin/pip install -r sealer/requirements.txt; npm run dev:env && npm run dev:sealer',
    );
  }
  // Drive reads a receipt with Tesseract (the phone-photo path of Expenses).
  if (spawnSync('tesseract', ['--version'], { encoding: 'utf8' }).status !== 0) {
    problems.push(
      'Tesseract is not installed (Drive reads receipts with it): apt-get install tesseract-ocr tesseract-ocr-fra',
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
  fakes: Object.fromEntries(Object.entries(fakes).map(([k, f]) => [k, `http://127.0.0.1:${f.port}`])),
};
// One secret per run for what the apps encrypt at rest (the connector keys of CRM, Docs and Expenses).
const secretKey = randomBytes(32).toString('base64');
// The tokens of the service accounts, made once ID runs (`makeServiceAccounts`) and read by `envFor`.
const serviceTokens = {};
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
  // A passkey step-up (Sign asks it of a colleague who signs) is made on the page of the app, not on ID's: ID accepts the
  // origins it is told (WEBAUTHN_ORIGINS, its own by default). All apps share the relying party `localhost`.
  ...(app === 'id'
    ? {
        WEBAUTHN_ORIGINS: Object.keys(services)
          .filter((a) => a !== 'hub')
          .map(url)
          .join(','),
      }
    : {}),
  ...(app === 'notes' ? { COLLAB_DEBOUNCE_MS: '300', PAGE_EVENT_SECONDS: '2' } : {}),
  ...(app === 'chat' ? { ...devEnv('chat'), HOST: '0.0.0.0' } : {}),
  ...(app === 'mail' ? { ...devEnv('mail'), MAIL_JOBS: 'on' } : {}),
  // Phase 3. Each app acts for others through its own ID service account (see `makeServiceAccounts`).
  ...(app === 'crm'
    ? { CRM_SECRET_KEY: secretKey, CRM_SERVICE_TOKEN: serviceTokens.crm, CRM_JOBS: 'off' }
    : {}),
  // Docs listens on every interface: Collabora runs in a container and calls /wopi on the host's address.
  ...(app === 'docs'
    ? {
        HOST: '0.0.0.0',
        // Collabora only lets a page on its own host name frame it (its CSP `frame-ancestors` is the host the browser
        // asked it on): the browser reaches it as `localhost`, like every app, Docs itself as `127.0.0.1`.
        DOCS_ENGINE_PUBLIC_URL: engines.collabora.replace('127.0.0.1', 'localhost'),
        DOCS_ENGINE_INTERNAL_URL: engines.collabora,
        DOCS_SECRET_KEY: secretKey,
        DOCS_SERVICE_TOKEN: serviceTokens.docs,
        DOCS_ENGINE_ADMIN_PASSWORD: devEnv('docs').COLLABORA_ADMIN_PASSWORD,
      }
    : {}),
  ...(app === 'sign' ? { ...devEnv('sign'), SIGN_SERVICE_TOKEN: serviceTokens.sign } : {}),
  ...(app === 'expenses'
    ? {
        EXPENSES_SECRET_KEY: secretKey,
        EXPENSES_SERVICE_TOKEN: serviceTokens.expenses,
        // Its confirmations leave from a shared mailbox of the organisation (`makeExpensesMailbox`).
        EXPENSES_MAIL_FROM: `frais@${org}.test`,
      }
    : {}),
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

/** An authorised call to ID's admin API, with the administrator's token (the one made by ID's own CLI). */
async function adminCall(token, method, path, body) {
  const res = await fetch(`${url('id')}${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`ID refused ${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

/** A token of one account from ID's CLI (`token <user>`, ID_SEED_DEMO only), valid for a day: a run lasts well under it. */
function cliToken(user) {
  const out = spawnSync(process.execPath, ['dist/cli.js', 'token', user], {
    cwd: services.id.dir,
    env: { ...envFor('id'), ID_SEED_DEMO: '1', ACCESS_TOKEN_TTL: '86400' },
    encoding: 'utf8',
  });
  if (out.status !== 0) throw new Error(`no token for ${user}: ${out.stderr || out.stdout}`);
  return out.stdout.trim();
}

/**
 * Four apps act for somebody else with nobody signed in (CRM makes Drive folders, Docs saves a document for the person
 * who edits it, Sign writes for an outside signer, Expenses reads a receipt that arrived later): each has an ID service
 * account, owned by the admin, in a group of its own that gives it the app roles it needs. The groups are made through
 * ID's admin API, as an administrator would; only the token comes from the CLI.
 */
async function makeServiceAccounts() {
  const adminToken = cliToken(state.admin.id);
  const wanted = {
    crm: [['drive', 'act-as']],
    docs: [
      ['drive', 'act-as'],
      ['docs', 'writer'],
    ],
    sign: [
      ['drive', 'act-as'],
      ['mail', 'sender'],
    ],
    expenses: [
      ['drive', 'act-as'],
      ['mail', 'sender'],
    ],
  };
  for (const [app, roles] of Object.entries(wanted)) {
    const id = `svc-${app}`;
    await adminCall(adminToken, 'POST', '/api/users', {
      kind: 'service',
      id,
      name: `Service ${app}`,
      ownerId: state.admin.id,
    });
    const team = await adminCall(adminToken, 'POST', '/api/teams', { name: `Service ${app}` });
    await adminCall(adminToken, 'PUT', `/api/teams/${team.id}/members/${id}`);
    await adminCall(
      adminToken,
      'PUT',
      `/api/teams/${team.id}/app-roles`,
      roles.map(([a, role]) => ({ app: a, role })),
    );
    // CRM makes `Clients / <account>` in the company space, which only an administrator of the organisation may
    // write in (a salesperson may not): its account is one, as the CRM README asks of a deployment.
    if (app === 'crm') await adminCall(adminToken, 'PATCH', `/api/users/${id}`, { role: 'admin' });
    serviceTokens[app] = cliToken(id);
  }
}

/**
 * The outside signer of the Sign story needs a mailbox the suite can read: the one-time code goes by mail, through Mail
 * and Stalwart as for anyone. Mail only makes mailboxes for People's employees, so this one is made in Stalwart itself
 * on the run's domain (JMAP, with the administrator's password, as `down` cleans it).
 */
async function makeExternalMailbox() {
  const password = devEnv('mail').STALWART_ADMIN_PASSWORD;
  const auth = `Basic ${Buffer.from(`admin:${password}`).toString('base64')}`;
  const call = async (method, args) => {
    const res = await fetch(`${engines.stalwart}/jmap/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
        methodCalls: [[method, args, 'c']],
      }),
    });
    return (await res.json()).methodResponses[0][1];
  };
  const dom = (await call('x:Domain/get', { ids: null, properties: ['name'] })).list.find(
    (d) => d.name === state.mailDomain,
  );
  const made = await call('x:Account/set', {
    create: {
      a: {
        '@type': 'User',
        name: 'lucie.client',
        domainId: dom.id,
        description: 'Outside signer of the suite',
      },
    },
  });
  if (!made.created?.a) throw new Error(`Stalwart refused the outside signer: ${JSON.stringify(made)}`);
  state.externalMail = { address: `lucie.client@${state.mailDomain}`, accountId: made.created.a.id };
  writeState(state);
}

/** The shared mailbox Expenses' approval mails leave from: Mail refuses a `from` that is not an address of the organisation. */
async function makeExpensesMailbox() {
  const res = await fetch(`${url('mail')}/api/admin/shared-mailboxes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cliToken(state.admin.id)}` },
    body: JSON.stringify({
      localPart: 'frais',
      domain: state.mailDomain,
      name: 'Notes de frais',
      managerIds: [state.admin.id],
    }),
  });
  if (!res.ok)
    throw new Error(`Mail refused the shared mailbox of Expenses: ${res.status} ${await res.text()}`);
}

/** The two fakes: plain Node servers, started like the apps (detached, pid kept for `down`). */
function startFakes() {
  for (const [name, f] of Object.entries(fakes)) {
    const log = join(logDir, `fake-${name}.log`);
    const fd = openSync(log, 'w');
    const child = spawn(process.execPath, [join(runDir, '..', 'scripts', f.file)], {
      env: { ...process.env, PORT: String(f.port) },
      detached: true,
      stdio: ['ignore', fd, fd],
    });
    child.unref();
    state.pids[`fake-${name}`] = child.pid;
    state.logs[`fake-${name}`] = log;
  }
  writeState(state);
}

async function waitFake(name) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${state.fakes[name]}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`the fake ${name} did not start, see ${state.logs[`fake-${name}`]}`);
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

  startFakes();
  await Promise.all(Object.keys(fakes).map(waitFake));
  start('id');
  await waitHealth('id');
  await makeServiceAccounts();
  // Drive reads its S3 keys from its own .env.dev (the same file `npm start` loads).
  start('drive', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  for (const app of ['hub', 'people', 'home', 'tasks', 'notes']) start(app);
  start('chat', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  start('mail', ['--env-file-if-exists=.env.dev', 'dist/main.js']);
  for (const app of ['crm', 'docs', 'sign', 'expenses']) start(app);
  await Promise.all(
    [
      'drive',
      'hub',
      'people',
      'home',
      'tasks',
      'notes',
      'chat',
      'mail',
      'crm',
      'docs',
      'sign',
      'expenses',
    ].map(waitHealth),
  );
  await enableMail();
  await makeExpensesMailbox();
  await makeExternalMailbox();
} catch (err) {
  console.error(err.message);
  spawnSync(process.execPath, [join(runDir, '..', 'scripts', 'down.mjs')], { stdio: 'inherit' });
  process.exit(1);
}

console.log(`organisation ${org}, all services healthy`);
for (const app of Object.keys(state.logs))
  console.log(
    `  ${app.padEnd(16)} ${state.urls[app] ?? state.fakes[app.replace('fake-', '')]}  log: ${state.logs[app]}`,
  );
console.log(`  admin passkey link: ${state.admin.enrolUrl}`);
