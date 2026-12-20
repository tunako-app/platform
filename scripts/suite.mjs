// `npm run suite:up` / `suite:down`: runs the twelve Tunako apps, the hub and the engines they need from container
// images, on one machine with Docker. Nothing else to install: no build, no checkout of the apps.
//
//   TUNAKO_VERSION=<tag> npm run suite:up     (the tag of ghcr.io/tunako-app/<name>, default `latest`)
//
// What it does, in order, because some steps need the one before them to run:
//   1. writes stack/suite.env: the settings, the generated secrets (kept on later runs) and every address
//   2. starts the shared services, the engines, and sets Stalwart up (hostname and default domain)
//   3. starts ID, then makes the ID service accounts CRM, Docs, Sign and Expenses act with and their tokens
//   4. starts everything else and waits until every container is healthy
// Running it again changes nothing that already works: the secrets, the accounts and the data are reused.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The end-to-end suite runs the same script on a project, a secrets file and extra compose files of its own (the
// test-only environment lives in e2e/), so that it never touches an installation: these three variables, nothing else.
export const envFile = process.env.TUNAKO_SUITE_ENV_FILE ?? join(root, 'stack', 'suite.env');
export const stateFile = envFile.replace(/\.env$/, '.state.json');
const project = process.env.TUNAKO_SUITE_PROJECT ?? 'tunako-suite';
const extraFiles = (process.env.TUNAKO_SUITE_COMPOSE_FILES ?? '').split(',').filter(Boolean);

/** The twelve apps and their ports (DEFAULT_PORTS of packages/nest/src/config.ts), in the order they are listed. */
export const APPS = {
  id: 5100,
  home: 5111,
  people: 5113,
  drive: 5103,
  chat: 5101,
  tasks: 5102,
  mail: 5105,
  notes: 5109,
  crm: 5106,
  docs: 5108,
  sign: 5115,
  expenses: 5112,
};
/** What a browser reaches besides the apps: the hub (always on) and the two engines the browser talks to itself. */
export const PUBLIC = { ...APPS, hub: 5104, livekit: 5134, collabora: 5140 };

// Why `tunako.localhost` and not `localhost`: Chrome refuses a passkey on `id.localhost` ("The RP ID "localhost" is
// invalid for this domain"), because `localhost` acts as a public suffix and cannot be the relying party of its
// subdomains. `tunako.localhost` can, and browsers still resolve it to the loopback by themselves.
/** The address of a name from a pattern: `http://<app>.tunako.localhost:<port>` or, behind a proxy, `https://<app>.example.com`. */
export function addressOf(pattern, name, port) {
  return pattern.replaceAll('<app>', name).replaceAll('<port>', String(port));
}

/**
 * The parent domain of the apps: the pattern's host without its `<app>.` label (`localhost`, `example.com`). It is the
 * WebAuthn relying party, so that a passkey asked on the page of any app is valid.
 */
export function parentDomain(pattern) {
  const host = new URL(addressOf(pattern, 'id', 0)).hostname;
  return pattern.includes('//<app>.') ? host.slice('id.'.length) : host;
}

/** A URL as the text of a regular expression, for the one setting that is one (Collabora's WOPI hosts). */
export const asRegex = (url) => url.replace(/[.[\]()?+*^$|\\]/g, '\\$&');

/** KEY=value lines to an object. */
export function parseEnv(text) {
  return Object.fromEntries(
    text
      .split('\n')
      .filter((l) => l.includes('=') && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
}

/** The `exp` (seconds) of a JWT, 0 when it is not one. */
export function expiry(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp ?? 0;
  } catch {
    return 0;
  }
}

const hex = (bytes) => randomBytes(bytes).toString('hex');
const b64 = (bytes) => randomBytes(bytes).toString('base64');

/** Every secret and how it is made. A secret already in the file is never replaced: data is encrypted with it. */
const SECRETS = {
  S3_ACCESS_KEY: () => hex(12),
  S3_SECRET_KEY: () => hex(24),
  // Key-encryption key of SeaweedFS's server-side encryption at rest.
  WEED_S3_SSE_KEK: () => hex(32),
  LIVEKIT_API_KEY: () => `API${hex(6)}`,
  LIVEKIT_API_SECRET: () => hex(24),
  STALWART_ADMIN_PASSWORD: () => hex(18),
  COLLABORA_ADMIN_PASSWORD: () => hex(18),
  // What each app encrypts at rest (connector keys, signing links, the sealing certificate).
  CRM_SECRET_KEY: () => b64(32),
  DOCS_SECRET_KEY: () => b64(32),
  EXPENSES_SECRET_KEY: () => b64(32),
  SIGN_SECRET_KEY: () => b64(32),
  // What the sealer asks of its caller: the sealing certificate's private key travels in the request.
  SEALER_TOKEN: () => hex(18),
};

/** The ID service accounts, and the app roles each needs (what each app's README asks of its token). */
const SERVICE_ACCOUNTS = {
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
const tokenKey = (app) => `${app.toUpperCase()}_SERVICE_TOKEN`;
/** A service token lives 30 days (ID's `token` command is the only way to get one) and is made again with 7 left. */
const TOKEN_SECONDS = 30 * 86_400;
const RENEW_BEFORE_SECONDS = 7 * 86_400;

/**
 * The content of stack/suite.env for what is already in the file (`old`) and what the caller set (`wanted`): the
 * settings, then the generated secrets, then every address the pattern gives. Returns the object, in file order.
 */
export function buildEnv(old, wanted = {}) {
  const pick = (key, fallback) => wanted[key] ?? old[key] ?? fallback;
  const org = pick('TUNAKO_ORG', 'acme');
  const pattern = pick('TUNAKO_URL_PATTERN', 'http://<app>.tunako.localhost:<port>');
  const mailDomain = pick('TUNAKO_MAIL_DOMAIN', `${org}.test`);
  const env = {
    TUNAKO_ORG: org,
    TUNAKO_URL_PATTERN: pattern,
    TUNAKO_MAIL_DOMAIN: mailDomain,
    ID_ORG_NAME: pick('ID_ORG_NAME', 'Tunako'),
    ID_ADMIN_ID: pick('ID_ADMIN_ID', 'admin'),
    ID_ADMIN_NAME: pick('ID_ADMIN_NAME', 'Administrator'),
    ID_ADMIN_EMAIL: pick('ID_ADMIN_EMAIL', `admin@${mailDomain}`),
    TUNAKO_APPS: Object.keys(APPS).join(','),
    COMPOSE_PROFILES: ['suite', ...Object.keys(APPS)].join(','),
    OPENFGA_DATASTORE_ENGINE: 'postgres',
    OPENFGA_DATASTORE_URI: 'postgres://postgres@postgres:5432/openfga?sslmode=disable',
    // A service token lives as long as ID's `token` command was told: apps forget a revocation only after this.
    TOKEN_MAX_AGE_SECONDS: String(TOKEN_SECONDS),
  };
  for (const [key, make] of Object.entries(SECRETS)) env[key] = old[key] || make();
  for (const app of Object.keys(SERVICE_ACCOUNTS))
    env[tokenKey(app)] = wanted[tokenKey(app)] ?? old[tokenKey(app)] ?? '';
  for (const [name, port] of Object.entries(PUBLIC)) {
    const url = addressOf(pattern, name, port);
    env[`APP_URL_${name.toUpperCase()}`] = name === 'livekit' ? url.replace(/^http/, 'ws') : url;
    env[`${name.toUpperCase()}_HOST`] = new URL(url).hostname;
  }
  env.LIVEKIT_URL = env.APP_URL_LIVEKIT;
  env.WEBAUTHN_RP_ID = parentDomain(pattern);
  env.WEBAUTHN_ORIGINS = Object.keys(APPS)
    .map((app) => env[`APP_URL_${app.toUpperCase()}`])
    .join(',');
  env.COLLABORA_WOPI_HOST = asRegex(env.APP_URL_DOCS);
  env.MAIL_SERVER_HOST = `mail.${mailDomain}`;
  env.EXPENSES_MAIL_FROM = `frais@${mailDomain}`;
  return env;
}

const writeEnv = (env) =>
  writeFileSync(
    envFile,
    `${Object.entries(env)
      .map(([k, v]) => `${k}=${v}`)
      .join('\n')}\n`,
    { mode: 0o600 },
  );

const composeFiles = () => [join(root, 'stack', 'compose.yaml'), ...extraFiles].flatMap((f) => ['-f', f]);

/** `docker compose` for this suite. Output goes to the terminal unless `capture` is set. */
function compose(args, { capture = false, env = {} } = {}) {
  const run = spawnSync(
    'docker',
    ['compose', '-p', project, '--env-file', envFile, ...composeFiles(), ...args],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    },
  );
  if (run.status !== 0)
    throw new Error(`docker compose ${args.join(' ')} failed${capture ? `: ${run.stderr}` : ''}`);
  return run.stdout?.trim();
}

const local = (port) => `http://127.0.0.1:${port}`;

async function waitFor(what, test) {
  for (let i = 0; i < 90; i++) {
    try {
      if (await test()) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${what} did not answer in time`);
}

/**
 * Stalwart starts empty and in a "not set up" state: its bootstrap API gives it a hostname and the default domain, and
 * it reads them at its next start. Same steps as `npm run dev:stalwart` of the Mail repository. A server that is
 * already set up is left alone. The spam filter goes off, as it does there: a development or evaluation server
 * receives mail from made-up senders, which fails SPF and DKIM and would land in Junk.
 */
async function setUpStalwart(env) {
  const url = local(5190);
  const auth = `Basic ${Buffer.from(`admin:${env.STALWART_ADMIN_PASSWORD}`).toString('base64')}`;
  const jmap = async (method, args) => {
    const res = await fetch(`${url}/jmap/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
        methodCalls: [[method, args, 'a']],
      }),
    });
    return (await res.json()).methodResponses[0][1];
  };
  const noSpamFilter = async () => {
    const set = await jmap('x:SpamSettings/set', { update: { singleton: { enable: false } } });
    if (!set.updated)
      throw new Error(`Stalwart refused to switch the spam filter off: ${JSON.stringify(set)}`);
    const reload = await jmap('x:Action/set', { create: { a: { '@type': 'ReloadSettings' } } });
    if (!reload.created)
      throw new Error(`Stalwart refused to reload its settings: ${JSON.stringify(reload)}`);
  };
  const account = await (await fetch(`${url}/api/account`, { headers: { Authorization: auth } })).json();
  if (account.permissions?.includes('sysBootstrapUpdate')) {
    const set = await jmap('x:Bootstrap/set', {
      update: {
        singleton: {
          defaultHostname: env.MAIL_SERVER_HOST,
          defaultDomain: env.TUNAKO_MAIL_DOMAIN,
          requestTlsCertificate: false,
        },
      },
    });
    if (!set.updated) throw new Error(`Stalwart refused its bootstrap: ${JSON.stringify(set)}`);
    compose(['restart', 'stalwart']);
    await waitFor('Stalwart', async () => (await fetch(`${url}/healthz/live`)).ok);
  }
  await noSpamFilter();
}

/** A token of one ID account, from ID's own command. See `makeServiceAccounts` for why it is the demo one. */
function idToken(user) {
  return compose(
    [
      'exec',
      '-T',
      '-e',
      'ID_SEED_DEMO=1',
      '-e',
      `ACCESS_TOKEN_TTL=${TOKEN_SECONDS}`,
      'id',
      'node',
      'dist/cli.js',
      'token',
      user,
    ],
    { capture: true },
  );
}

/** Does ID accept this token? A wiped database makes every token of the file stale before it expires. */
async function accepted(token) {
  if (!token || expiry(token) - Date.now() / 1000 < RENEW_BEFORE_SECONDS) return false;
  const res = await fetch(`${local(APPS.id)}/api/me`, { headers: { authorization: `Bearer ${token}` } });
  return res.ok;
}

/**
 * CRM, Docs, Sign and Expenses act for somebody else with nobody signed in (CRM makes Drive folders, Docs saves a
 * document for the person who edits it, Sign writes for an outside signer, Expenses reads a receipt that arrived
 * later): each has an ID service account, owned by the administrator, in a group of its own that gives it the app
 * roles it needs. The accounts and groups are made through ID's admin API, as an administrator would.
 *
 * THE GAP: ID has no way to give a service account a token other than `node dist/cli.js token <user>`, which exists
 * for demo and development and refuses to run unless ID_SEED_DEMO=1 (it signs in without any factor). This is the
 * one function that uses it, and only on the container of ID, for the one command: the flag is not in the
 * container's environment. A real way (a token issued by an administrator from the console, or a client credentials
 * grant for service accounts) belongs in ID.
 */
async function makeServiceAccounts(env) {
  const stale = [];
  for (const app of Object.keys(SERVICE_ACCOUNTS)) if (!(await accepted(env[tokenKey(app)]))) stale.push(app);
  if (!stale.length) return {};
  const adminToken = idToken(env.ID_ADMIN_ID);
  const call = async (method, path, body, allow = []) => {
    const res = await fetch(`${local(APPS.id)}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok && !allow.includes(res.status))
      throw new Error(`ID refused ${method} ${path}: ${res.status} ${await res.text()}`);
    return res.ok && res.status !== 204 ? res.json() : null;
  };
  const tokens = {};
  for (const app of stale) {
    const id = `svc-${app}`;
    if (!(await call('GET', `/api/users/${id}`, undefined, [404]))) {
      await call('POST', '/api/users', {
        kind: 'service',
        id,
        name: `Service ${app}`,
        ownerId: env.ID_ADMIN_ID,
      });
    }
    const name = `Service ${app}`;
    const team =
      (await call('GET', '/api/teams?origin=manual')).find((t) => t.name === name) ??
      (await call('POST', '/api/teams', { name }));
    await call('PUT', `/api/teams/${team.id}/members/${id}`);
    await call(
      'PUT',
      `/api/teams/${team.id}/app-roles`,
      SERVICE_ACCOUNTS[app].map(([a, role]) => ({ app: a, role })),
    );
    // CRM makes `Clients / <account>` in the company space, which only an administrator of the organisation may
    // write in: its account is one, as the CRM README asks of a deployment.
    if (app === 'crm') await call('PATCH', `/api/users/${id}`, { role: 'admin' });
    tokens[tokenKey(app)] = idToken(id);
  }
  return tokens;
}

async function up() {
  if (spawnSync('docker', ['compose', 'version'], { stdio: 'ignore' }).status !== 0) {
    throw new Error('docker compose is not available: install Docker with the compose plugin');
  }
  const first = !existsSync(envFile);
  const settings = [
    'TUNAKO_ORG',
    'TUNAKO_URL_PATTERN',
    'TUNAKO_MAIL_DOMAIN',
    'ID_ORG_NAME',
    'ID_ADMIN_ID',
    'ID_ADMIN_NAME',
    'ID_ADMIN_EMAIL',
  ];
  const wanted = Object.fromEntries(settings.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  let env = buildEnv(first ? {} : parseEnv(readFileSync(envFile, 'utf8')), wanted);
  writeEnv(env);

  console.log('shared services and engines');
  compose(['up', '-d', '--wait', 'postgres', 'nats', 'openfga', 'meilisearch']);
  // A one-shot: `--wait` would call its normal end a failure, so it runs on its own and the exit code is its result.
  compose(['up', '--no-deps', '--exit-code-from', 'seed', 'seed']);
  compose(['up', '-d', '--wait', 'seaweedfs', 'livekit', 'stalwart', 'collabora', 'sealer']);
  await setUpStalwart(env);

  console.log('ID and its service accounts');
  compose(['up', '-d', '--wait', 'id']);
  env = buildEnv(env, await makeServiceAccounts(env));
  writeEnv(env);

  console.log('the other apps');
  compose(['up', '-d', '--wait']);

  const state = {
    project,
    envFile,
    org: env.TUNAKO_ORG,
    urlPattern: env.TUNAKO_URL_PATTERN,
    urls: Object.fromEntries(Object.keys(PUBLIC).map((name) => [name, env[`APP_URL_${name.toUpperCase()}`]])),
    ports: PUBLIC,
    admin: { id: env.ID_ADMIN_ID, name: env.ID_ADMIN_NAME, email: env.ID_ADMIN_EMAIL },
    serviceAccounts: Object.keys(SERVICE_ACCOUNTS).map((app) => `svc-${app}`),
    // The domain Stalwart answers for. ID does not know it yet: the administrator adds it in ID and proves it with
    // the DNS record, then turns mail on for it in Mail (`PUT /api/admin/domains/<domain>`).
    mailDomain: env.TUNAKO_MAIL_DOMAIN,
    mailDomainVerified: false,
  };
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);

  console.log('\nthe suite is up:');
  for (const app of Object.keys(APPS))
    console.log(`  ${app.padEnd(9)} ${env[`APP_URL_${app.toUpperCase()}`]}`);
  console.log(`  hub       ${env.APP_URL_HUB}`);
  if (first) {
    const link = compose(['exec', '-T', 'id', 'node', 'dist/cli.js', 'enrol', env.ID_ADMIN_ID, 'invite'], {
      capture: true,
    });
    console.log(
      `\nCreate the passkey of the administrator (${env.ID_ADMIN_EMAIL}), the link is valid for one hour:\n  ${link}`,
    );
    console.log(
      `A new link later: docker compose -p ${project} --env-file ${envFile} -f stack/compose.yaml exec id node dist/cli.js enrol ${env.ID_ADMIN_ID}`,
    );
  }
}

function down(args) {
  if (!existsSync(envFile)) return console.log(`nothing to stop: ${envFile} does not exist`);
  // Containers go, data and secrets stay. `down --volumes` also deletes the data.
  compose(['down', ...args]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...rest] = process.argv.slice(2);
  try {
    if (command === 'up') await up();
    else if (command === 'down') down(rest);
    else throw new Error('usage: node scripts/suite.mjs up | down [docker compose down flags]');
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
