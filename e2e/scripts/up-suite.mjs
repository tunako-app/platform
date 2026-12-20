// Starts a fresh organisation against the CONTAINERS of `npm run suite:up` (platform/scripts/suite.mjs), instead of the
// checkouts (up.mjs). Same state file, same tests. What is a test shortcut is here or in compose.e2e.yaml, never in the
// suite script: the test-only environment of the apps, the verified mail domain, the mailbox of Expenses, the fakes.
//
//   TUNAKO_VERSION=<tag> npm run up:suite
//
// The e2e has a compose project of its own (`tunako-e2e`) and its own secrets file, so it never touches an installation
// made by `suite:up` (project `tunako-suite`). Both publish the same ports: stop the installation first.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { e2eDir, fakes, platformDir, runDir, startFakes, stateFile, waitFake, writeState } from './stack.mjs';

export const project = 'tunako-e2e';
export const suiteEnvFile = join(runDir, 'suite.env');
const composeFile = join(e2eDir, 'compose.e2e.yaml');
// The command prefix of every `docker compose` call on this stack: also what the tests use to reach ID's CLI.
export const compose = [
  'docker',
  'compose',
  '-p',
  project,
  '--env-file',
  suiteEnvFile,
  '-f',
  join(platformDir, 'stack', 'compose.yaml'),
  '-f',
  composeFile,
];
const local = (port) => `http://127.0.0.1:${port}`;

if (existsSync(stateFile)) {
  console.error('a run is already up (e2e/.run/state.json): `npm run down:suite` first');
  process.exit(1);
}
const installed = spawnSync('docker', ['compose', '-p', 'tunako-suite', 'ps', '-q'], { encoding: 'utf8' });
if (installed.stdout.trim()) {
  console.error(
    'the suite of `npm run suite:up` is running and publishes the same ports: `npm run suite:down` first',
  );
  process.exit(1);
}

// A fresh organisation needs fresh data. The e2e project is its own, so its volumes are wiped (never `tunako-suite`'s).
console.log(
  `wiping the volumes of the compose project ${project} (the end-to-end project only, not tunako-suite)`,
);
spawnSync('docker', ['compose', '-p', project, 'down', '--volumes', '--remove-orphans'], { stdio: 'ignore' });
rmSync(suiteEnvFile, { force: true });
mkdirSync(join(runDir, 'logs'), { recursive: true });

const run = Date.now().toString(36);
const org = `e2e${run}`;
const mailDomain = `${org}.test`;
const state = {
  mode: 'suite',
  run,
  org,
  startedAt: new Date().toISOString(),
  urls: {},
  logs: {},
  pids: {},
  databases: [],
  // The apps' own databases keep their names in the suite, and the stream and prefix are those compose.e2e.yaml sets.
  dbPrefix: '',
  natsStream: `E2E${run.toUpperCase()}`,
  natsPrefix: `e2e${run}`,
  admin: { id: 'admin', name: 'Alice Admin', email: `alice@${mailDomain}` },
  // The fakes run on the host and listen everywhere: the tests reach them on the loopback, and Expenses on its own
  // loopback through the relay of compose.e2e.yaml.
  fakes: Object.fromEntries(Object.entries(fakes).map(([k, f]) => [k, local(f.port)])),
  compose,
  stalwart: { url: local(5190), envFile: suiteEnvFile },
};
writeState(state);

/** `docker compose` on the e2e stack, its output returned. */
function exec(args, env = {}) {
  const out = spawnSync(compose[0], [...compose.slice(1), ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
  if (out.status !== 0) throw new Error(`${args.join(' ')} failed: ${out.stderr || out.stdout}`);
  return out.stdout.trim();
}
const suiteEnv = () =>
  Object.fromEntries(
    readFileSync(suiteEnvFile, 'utf8')
      .split('\n')
      .filter((l) => l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
/** ID's own `token` command, which needs its demo flag: a test shortcut, set for this one command. */
const adminToken = () =>
  exec(['exec', '-T', '-e', 'ID_SEED_DEMO=1', 'id', 'node', 'dist/cli.js', 'token', state.admin.id]);

try {
  startFakes(state, join(runDir, 'logs'), '0.0.0.0');
  await Promise.all(Object.keys(fakes).map((name) => waitFake(state, name)));

  const up = spawnSync(process.execPath, [join(platformDir, 'scripts', 'suite.mjs'), 'up'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      TUNAKO_SUITE_PROJECT: project,
      TUNAKO_SUITE_ENV_FILE: suiteEnvFile,
      TUNAKO_SUITE_COMPOSE_FILES: composeFile,
      // The tests reach PostgreSQL, NATS and Stalwart on the loopback, as in development: no stack/compose.secure.yaml.
      TUNAKO_SUITE_OPEN_SERVICES: '1',
      TUNAKO_ORG: org,
      ID_ORG_NAME: 'Acme E2E',
      ID_ADMIN_ID: state.admin.id,
      ID_ADMIN_NAME: state.admin.name,
      ID_ADMIN_EMAIL: state.admin.email,
      E2E_NATS_STREAM: state.natsStream,
      E2E_NATS_PREFIX: state.natsPrefix,
    },
  });
  if (up.status !== 0) throw new Error('suite.mjs up failed');
  const env = suiteEnv();
  state.urls = Object.fromEntries(
    Object.keys(JSON.parse(readFileSync(join(runDir, 'suite.state.json'), 'utf8')).urls).map((app) => [
      app,
      env[`APP_URL_${app.toUpperCase()}`],
    ]),
  );
  state.mailDomain = mailDomain;
  state.admin.enrolUrl = exec([
    'exec',
    '-T',
    'id',
    'node',
    'dist/cli.js',
    'enrol',
    state.admin.id,
    'invite',
  ]).match(/https?:\/\/\S+/)?.[0];
  writeState(state);

  // Mail makes a mailbox only on a domain ID owns and verified, and proving ownership is a DNS record a test cannot
  // publish: the row is written as verified in ID's database (the one shortcut), then Mail turns mail on for it.
  const db = new pg.Client({ connectionString: 'postgres://postgres@127.0.0.1:5132/id' });
  await db.connect();
  await db.query(
    `INSERT INTO domains (id, name, status, verification_value, is_primary, verified_at) VALUES ($1, $2, 'verified', 'e2e', true, now())`,
    [`dom${run}`, mailDomain],
  );
  await db.end();
  const token = adminToken();
  const mail = async (method, path, body) => {
    const res = await fetch(`${local(5105)}${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Mail refused ${method} ${path}: ${res.status} ${await res.text()}`);
  };
  await mail('PUT', `/api/admin/domains/${mailDomain}`, { mailEnabled: true, primary: true });
  // The shared mailbox Expenses' approval mails leave from (EXPENSES_MAIL_FROM is `frais@<domain>`).
  await mail('POST', '/api/admin/shared-mailboxes', {
    localPart: 'frais',
    domain: mailDomain,
    name: 'Notes de frais',
    managerIds: [state.admin.id],
  });

  // The outside signer of the Sign story needs a mailbox the tests can read, made in Stalwart itself (JMAP).
  const auth = `Basic ${Buffer.from(`admin:${env.STALWART_ADMIN_PASSWORD}`).toString('base64')}`;
  const jmap = async (method, args) => {
    const res = await fetch(`${local(5190)}/jmap/`, {
      method: 'POST',
      headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        using: ['urn:ietf:params:jmap:core', 'urn:stalwart:jmap'],
        methodCalls: [[method, args, 'c']],
      }),
    });
    return (await res.json()).methodResponses[0][1];
  };
  const dom = (await jmap('x:Domain/get', { ids: null, properties: ['name'] })).list.find(
    (d) => d.name === mailDomain,
  );
  const made = await jmap('x:Account/set', {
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
  state.externalMail = { address: `lucie.client@${mailDomain}`, accountId: made.created.a.id };
  writeState(state);
} catch (err) {
  console.error(err.message);
  spawnSync(process.execPath, [join(e2eDir, 'scripts', 'down-suite.mjs')], { stdio: 'inherit' });
  process.exit(1);
}
console.log(`organisation ${org}, the containers of ${project} are healthy`);
