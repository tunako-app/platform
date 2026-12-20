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
//
// Four ways to reach the apps, chosen by TUNAKO_URL_PATTERN and TUNAKO_PROXY (README, "Deploy on a server"):
//   http://<app>.tunako.localhost:<port>   the default, one machine, no TLS (passkeys work on `*.localhost`)
//   https://<app>.<domain>, TUNAKO_PROXY=caddy   a Caddy service of the stack serves the names with its own certificate
//                                          authority (the administrator installs its root on each device)
//   https://<app>.<domain>, TUNAKO_PROXY=none   the administrator's own reverse proxy forwards each name to
//                                          TUNAKO_BIND:<port> (the table `suite:up` prints, and the README)
//   https://<app>.<domain>, TUNAKO_PROXY=cloudflare   a `cloudflared` service of the stack opens a Cloudflare Tunnel;
//                                          nothing is published on the machine, the routes are set in the Cloudflare
//                                          dashboard (the table `suite:up` prints) and TUNNEL_TOKEN is written by hand
//                                          in the env file
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './suite-check.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// The end-to-end suite runs the same script on a project, a secrets file and extra compose files of its own (the
// test-only environment lives in e2e/), so that it never touches an installation: these three variables, nothing else.
export const envFile = process.env.TUNAKO_SUITE_ENV_FILE ?? join(root, 'stack', 'suite.env');
export const stateFile = envFile.replace(/\.env$/, '.state.json');
const project = process.env.TUNAKO_SUITE_PROJECT ?? 'tunako-suite';
const extraFiles = (process.env.TUNAKO_SUITE_COMPOSE_FILES ?? '').split(',').filter(Boolean);
// Test only (the end-to-end suite sets it): keep the development rules, which the tests rely on: the shared services
// published on the loopback, PostgreSQL on its own port with the password it was made with (the file always has one).
const openServices = process.env.TUNAKO_SUITE_OPEN_SERVICES === '1';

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

/**
 * The compose service and the container port each public name is routed to in Cloudflare Tunnel mode: the tunnel
 * runs in the stack network, so it reaches the service itself. It is the app's port, except Collabora, which listens on
 * 9980 inside (5140 is only the port the other modes publish it on).
 */
export const TUNNEL_TARGETS = Object.fromEntries(
  Object.entries(PUBLIC).map(([name, port]) => [
    name,
    { service: name, port: name === 'collabora' ? 9980 : port },
  ]),
);

/** The routes to enter in the Cloudflare dashboard: one `host -> service URL` per public name. */
export function tunnelRoutes(env) {
  return Object.entries(TUNNEL_TARGETS).map(([name, { service, port }]) => ({
    host: new URL(env[`APP_URL_${name.toUpperCase()}`].replace(/^ws/, 'http')).hostname,
    service: `http://${service}:${port}`,
  }));
}

/** What to tell the administrator when the tunnel's token is not in the env file, or null when it is. Never the token. */
export function tunnelTokenProblem(env, file) {
  if (env.TUNAKO_PROXY !== 'cloudflare' || env.TUNNEL_TOKEN) return null;
  return [
    `TUNAKO_PROXY=cloudflare needs the token of the tunnel, and ${file} has none. Nothing was started.`,
    `Create the tunnel in the Cloudflare dashboard (Networking, Tunnels; Zero Trust, Networks, Tunnels in older dashboards),`,
    `then add this line to ${file} with an editor, on this server (never on a command line, the token is a secret):`,
    '  TUNNEL_TOKEN=<the token of the tunnel>',
    'and run `npm run suite:up` again.',
  ].join('\n');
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
  // The shared services. PostgreSQL's password is in every DATABASE_URL (compose.yaml). The three below are for
  // compose.service-keys.yaml (opt-in, TUNAKO_SERVICE_KEYS=on): the kit cannot present them yet.
  POSTGRES_PASSWORD: () => hex(24),
  NATS_TOKEN: () => hex(24),
  OPENFGA_API_KEY: () => hex(24),
  MEILI_MASTER_KEY: () => hex(24),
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
  const tls = pattern.startsWith('https://');
  const proxy = pick('TUNAKO_PROXY', 'none');
  if (!['none', 'caddy', 'cloudflare'].includes(proxy))
    throw new Error(`TUNAKO_PROXY is none, caddy or cloudflare, not ${proxy}`);
  if (proxy !== 'none' && (!tls || pattern.includes('<port>')))
    throw new Error(
      `TUNAKO_PROXY=${proxy} needs an https pattern with no port, e.g. https://<app>.example.com`,
    );
  const caFile = pick('TUNAKO_CA_FILE', '');
  if (caFile && proxy === 'caddy')
    throw new Error('TUNAKO_CA_FILE is for your own proxy: Caddy brings its root');
  if (caFile && proxy === 'cloudflare')
    throw new Error('TUNAKO_CA_FILE is for your own proxy: Cloudflare presents a public certificate');
  const env = {
    TUNAKO_ORG: org,
    TUNAKO_URL_PATTERN: pattern,
    TUNAKO_MAIL_DOMAIN: mailDomain,
    // The address the apps' ports are published on, and the public IP LiveKit tells a browser to send media to.
    TUNAKO_BIND: pick('TUNAKO_BIND', '127.0.0.1'),
    TUNAKO_PROXY: proxy,
    TUNAKO_PUBLIC_IP: pick('TUNAKO_PUBLIC_IP', ''),
    TUNAKO_CA_FILE: caFile,
    TUNAKO_SERVICE_KEYS: pick('TUNAKO_SERVICE_KEYS', 'off'),
    ID_ORG_NAME: pick('ID_ORG_NAME', 'Tunako'),
    ID_ADMIN_ID: pick('ID_ADMIN_ID', 'admin'),
    ID_ADMIN_NAME: pick('ID_ADMIN_NAME', 'Administrator'),
    ID_ADMIN_EMAIL: pick('ID_ADMIN_EMAIL', `admin@${mailDomain}`),
    TUNAKO_APPS: Object.keys(APPS).join(','),
    COMPOSE_PROFILES: ['suite', ...Object.keys(APPS), ...(proxy === 'none' ? [] : [proxy])].join(','),
    OPENFGA_DATASTORE_ENGINE: 'postgres',
    // A service token lives as long as ID's `token` command was told: apps forget a revocation only after this.
    TOKEN_MAX_AGE_SECONDS: String(TOKEN_SECONDS),
  };
  for (const [key, make] of Object.entries(SECRETS)) env[key] = old[key] || make();
  // The tunnel's token is the one secret that is not made here: the administrator writes it in the file by hand (it is
  // never read from the environment of a command, where it would end in a shell history), and a rewrite keeps it.
  if (old.TUNNEL_TOKEN) env.TUNNEL_TOKEN = old.TUNNEL_TOKEN;
  env.OPENFGA_DATASTORE_URI = `postgres://postgres:${env.POSTGRES_PASSWORD}@postgres:5432/openfga?sslmode=disable`;
  for (const app of Object.keys(SERVICE_ACCOUNTS))
    env[tokenKey(app)] = wanted[tokenKey(app)] ?? old[tokenKey(app)] ?? '';
  for (const [name, port] of Object.entries(PUBLIC)) {
    const url = addressOf(pattern, name, port);
    env[`APP_URL_${name.toUpperCase()}`] = name === 'livekit' ? url.replace(/^http/, 'ws') : url;
    env[`${name.toUpperCase()}_HOST`] = new URL(url).hostname;
    // Behind HTTPS the public name leads to the proxy, never to the app: the app keeps only its service name.
    if (tls) env[`${name.toUpperCase()}_ALIAS`] = name;
  }
  env.LIVEKIT_URL = env.APP_URL_LIVEKIT;
  env.WEBAUTHN_RP_ID = parentDomain(pattern);
  env.WEBAUTHN_ORIGINS = Object.keys(APPS)
    .map((app) => env[`APP_URL_${app.toUpperCase()}`])
    .join(',');
  env.COLLABORA_WOPI_HOST = asRegex(env.APP_URL_DOCS);
  env.MAIL_SERVER_HOST = `mail.${mailDomain}`;
  env.EXPENSES_MAIL_FROM = `frais@${mailDomain}`;
  // Who must trust whom. A Node container reads one root certificate file (NODE_EXTRA_CA_CERTS) from /tunako-ca, which
  // is the volume Caddy copies its root certificate to, or the directory of the administrator's file; Collabora gets the same file for its WOPI
  // calls to Docs, and is told that a proxy ends the TLS in front of it and under which name.
  if (proxy === 'caddy') {
    env.TUNAKO_CA_DIR = 'tunako-ca';
    env.TUNAKO_NODE_CA = '/tunako-ca/root.crt';
  } else if (caFile) {
    env.TUNAKO_CA_DIR = dirname(caFile);
    env.TUNAKO_NODE_CA = `/tunako-ca/${basename(caFile)}`;
  }
  if (tls) {
    env.COLLABORA_TERMINATION = 'true';
    env.COLLABORA_EXTRA = [
      `--o:server_name=${new URL(env.APP_URL_COLLABORA).host}`,
      // Its default is not to verify the hosts it calls (a warning in the log, nothing more): verify, against our root.
      '--o:ssl.ssl_verification=true',
      env.TUNAKO_NODE_CA && `--o:ssl.ca_file_path=${env.TUNAKO_NODE_CA}`,
      env.TUNAKO_NODE_CA && `--o:storage.ssl.ca_file_path=${env.TUNAKO_NODE_CA}`,
    ]
      .filter(Boolean)
      .join(' ');
  }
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

/** compose.yaml, then what makes it an installation (hidden ports, the opt-in service keys), then the caller's files. */
function composeFiles(env = {}) {
  const stack = (f) => join(root, 'stack', f);
  return [
    stack('compose.yaml'),
    ...(openServices ? [] : [stack('compose.secure.yaml')]),
    // Cloudflare Tunnel: no port at all, LiveKit's media ones only when a public IP is given for them.
    ...(env.TUNAKO_PROXY === 'cloudflare' ? [stack('compose.tunnel.yaml')] : []),
    ...(env.TUNAKO_PROXY === 'cloudflare' && env.TUNAKO_PUBLIC_IP
      ? [stack('compose.tunnel-media.yaml')]
      : []),
    ...(env.TUNAKO_SERVICE_KEYS === 'on' ? [stack('compose.service-keys.yaml')] : []),
    ...extraFiles,
  ].flatMap((f) => ['-f', f]);
}
let currentEnv = {};

/** `docker compose` for this suite. Output goes to the terminal unless `capture` is set. */
function compose(args, { capture = false, env = {}, input } = {}) {
  const run = spawnSync(
    'docker',
    ['compose', '-p', project, '--env-file', envFile, ...composeFiles(currentEnv), ...args],
    {
      cwd: root,
      input,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: [
        input === undefined ? 'ignore' : 'pipe',
        capture ? 'pipe' : 'inherit',
        capture ? 'pipe' : 'inherit',
      ],
    },
  );
  if (run.status !== 0)
    throw new Error(`docker compose ${args.join(' ')} failed${capture ? `: ${run.stderr}` : ''}`);
  return run.stdout?.trim();
}

/**
 * Stalwart starts empty and in a "not set up" state: its bootstrap API gives it a hostname and the default domain, and
 * it reads them at its next start. Same steps as `npm run dev:stalwart` of the Mail repository. A server that is
 * already set up is left alone. The spam filter goes off, as it does there: a development or evaluation server
 * receives mail from made-up senders, which fails SPF and DKIM and would land in Junk.
 */
async function setUpStalwart(env) {
  // Through `docker compose exec`, with the container's own copy of the administrator's login (the image has curl):
  // an installation does not publish Stalwart's management port, and the password is never on a command line.
  const stalwart = (path, body) =>
    JSON.parse(
      compose(
        [
          'exec',
          '-T',
          'stalwart',
          'sh',
          '-c',
          `curl -s -u "$STALWART_RECOVERY_ADMIN" ${body === undefined ? '' : '-H "Content-Type: application/json" --data-binary @-'} "http://127.0.0.1:8080${path}"`,
        ],
        { capture: true, input: body },
      ),
    );
  const jmap = async (method, args) =>
    (
      await stalwart(
        '/jmap/',
        JSON.stringify({
          using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
          methodCalls: [[method, args, 'a']],
        }),
      )
    ).methodResponses[0][1];
  const noSpamFilter = async () => {
    const set = await jmap('x:SpamSettings/set', { update: { singleton: { enable: false } } });
    if (!set.updated)
      throw new Error(`Stalwart refused to switch the spam filter off: ${JSON.stringify(set)}`);
    const reload = await jmap('x:Action/set', { create: { a: { '@type': 'ReloadSettings' } } });
    if (!reload.created)
      throw new Error(`Stalwart refused to reload its settings: ${JSON.stringify(reload)}`);
  };
  const account = await stalwart('/api/account');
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
    compose(['up', '-d', '--wait', 'stalwart']);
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

/**
 * A request to ID's API, made from inside its container: in Cloudflare Tunnel mode no port is published on the machine,
 * so ID is not reachable from here, and this works the same in every mode. The token and the body go in on stdin (never on
 * a command line). Returns what `fetch` would: `ok`, `status`, `json()` and `text()`.
 */
async function idRequest(method, path, { token, body } = {}) {
  const script =
    "const i=JSON.parse(require('fs').readFileSync(0,'utf8'));" +
    "fetch('http://127.0.0.1:5100'+i.path,{method:i.method,headers:i.headers,body:i.body})" +
    '.then(async r=>process.stdout.write(JSON.stringify({status:r.status,text:await r.text()})))';
  const headers = {
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  };
  const out = compose(['exec', '-T', 'id', 'node', '-e', script], {
    capture: true,
    input: JSON.stringify({
      method,
      path,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  });
  const { status, text } = JSON.parse(out);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
  };
}

/** Does ID accept this token? A wiped database makes every token of the file stale before it expires. */
async function accepted(token) {
  if (!token || expiry(token) - Date.now() / 1000 < RENEW_BEFORE_SECONDS) return false;
  return (await idRequest('GET', '/api/me', { token })).ok;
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
    const res = await idRequest(method, path, { token: adminToken, body });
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
  // Cloudflare mode refuses a missing TUNNEL_TOKEN after writing the env file, so the run that
  // really starts the suite can be the second: the link follows the state file, not the env file.
  const neverStarted = !existsSync(stateFile);
  const settings = [
    'TUNAKO_ORG',
    'TUNAKO_URL_PATTERN',
    'TUNAKO_MAIL_DOMAIN',
    'TUNAKO_BIND',
    'TUNAKO_PROXY',
    'TUNAKO_PUBLIC_IP',
    'TUNAKO_CA_FILE',
    'TUNAKO_SERVICE_KEYS',
    'ID_ORG_NAME',
    'ID_ADMIN_ID',
    'ID_ADMIN_NAME',
    'ID_ADMIN_EMAIL',
  ];
  const wanted = Object.fromEntries(settings.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  let env = buildEnv(first ? {} : parseEnv(readFileSync(envFile, 'utf8')), wanted);
  writeEnv(env);
  currentEnv = env;
  const noToken = tunnelTokenProblem(env, envFile);
  if (noToken) throw new Error(noToken);
  // The apps and Collabora do not run as root: a certificate (public by nature) they cannot read is ignored by Node and
  // crashes Collabora, so say it here instead of at a container's first log line.
  if (env.TUNAKO_CA_FILE && (!existsSync(env.TUNAKO_CA_FILE) || !(statSync(env.TUNAKO_CA_FILE).mode & 0o004)))
    throw new Error(
      `TUNAKO_CA_FILE ${env.TUNAKO_CA_FILE} must exist and be readable by everyone (chmod 644)`,
    );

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
  currentEnv = env;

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
  if (env.TUNAKO_PROXY === 'caddy') {
    console.log(
      `\nCaddy's root certificate, to install on every device that opens these addresses:\n  docker compose -p ${project} --env-file ${envFile} -f stack/compose.yaml cp caddy:/tunako-ca/root.crt ./tunako-root.crt`,
    );
  } else if (env.TUNAKO_PROXY === 'cloudflare') {
    console.log(
      '\nIn the Cloudflare dashboard, on the tunnel (Networking, Tunnels, the tunnel, Routes, Add route, Published application),' +
        '\nadd one route per row, type HTTP, nothing else to set on the route (websockets: keep Network, WebSockets on for the domain):',
    );
    for (const { host, service } of tunnelRoutes(env)) console.log(`  ${host.padEnd(30)} -> ${service}`);
    console.log(
      'The tunnel is up when `cloudflared` is healthy; a name with no route answers with a Cloudflare error page.',
    );
  } else if (env.TUNAKO_URL_PATTERN.startsWith('https://')) {
    console.log(
      '\nForward each name to the address of its port (websockets on, no body limit, long timeouts):',
    );
    for (const [name, port] of Object.entries(PUBLIC))
      console.log(
        `  ${env[`APP_URL_${name.toUpperCase()}`].replace(/^ws/, 'http').padEnd(40)} -> ${env.TUNAKO_BIND}:${port}`,
      );
  }
  if (!openServices) {
    console.log('\nwhat is reachable from outside the Docker network:');
    if (!(await check({ project, envFile, env }))) process.exitCode = 1;
  }
  if (neverStarted) {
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
  currentEnv = parseEnv(readFileSync(envFile, 'utf8'));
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
