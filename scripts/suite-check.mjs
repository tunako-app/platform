// `npm run suite:check`: what can be reached from outside the Docker network, and whether the shared services ask
// for credentials. Exit code 1 when an internal service is reachable (or accepts a connection with no password), so
// that it can stand in a deployment script. `suite:up` runs it as its last step.
//
// Three questions, each answered by looking and not by reading the compose files:
//   1. which ports does Docker publish for each container (`docker compose ps`)?
//   2. does anything answer on the address the ports are published on, at the ports an internal service had in the
//      development stack? (A published port is not the only way: another process could listen there.)
//   3. does PostgreSQL refuse a connection over TCP with no password?
// Only the apps, the hub, the engines a browser talks to (LiveKit, Collabora) and the `caddy` proxy may be published.
// With TUNAKO_PROXY=cloudflare it is the other way round: NOTHING may be published (the tunnel is the only way in, and
// it goes out from inside the stack network), except LiveKit's two media ports when TUNAKO_PUBLIC_IP is set, and the
// `cloudflared` container must be running and healthy.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The services that are never reached from outside, whatever the mode. */
const INTERNAL = [
  'postgres',
  'nats',
  'openfga',
  'openfga-migrate',
  'meilisearch',
  'seaweedfs',
  'stalwart',
  'sealer',
];
/** The host ports these services had in the development stack (compose.yaml): nothing may answer on them. */
const INTERNAL_PORTS = [5132, 5122, 5182, 5180, 5177, 5133, 5190, 5125, 5150];

/** The host ports of the apps, the hub and the two engines in the other modes: in Cloudflare Tunnel mode nothing answers on them either. */
const PUBLIC_PORTS = [
  5100, 5101, 5102, 5103, 5104, 5105, 5106, 5108, 5109, 5111, 5112, 5113, 5115, 5134, 5140,
];

/**
 * What is published and must not be, in Cloudflare Tunnel mode (an empty list in any other mode). `containers` is the
 * JSON of `docker compose ps`. LiveKit's media ports (5135/tcp, 5136/udp) are allowed when TUNAKO_PUBLIC_IP is set.
 */
export function tunnelPublished(containers, env) {
  if (env.TUNAKO_PROXY !== 'cloudflare') return [];
  return containers.flatMap((c) =>
    (c.Publishers ?? [])
      .filter((p) => p.PublishedPort)
      .filter(
        (p) => !(env.TUNAKO_PUBLIC_IP && c.Service === 'livekit' && [5135, 5136].includes(p.TargetPort)),
      )
      .map(
        (p) => `${c.Service.padEnd(10)} ${p.URL || '*'}:${p.PublishedPort}/${p.Protocol} -> ${p.TargetPort}`,
      ),
  );
}

const open = (host, port) =>
  new Promise((resolve) => {
    const socket = createConnection({ host, port, timeout: 800 });
    socket.once('connect', () => resolve(true));
    socket.once('timeout', () => resolve(false));
    socket.once('error', () => resolve(false));
    socket.once('connect', () => socket.destroy());
  });

/** The addresses an outsider could use: the one the ports are bound to, or every address of the machine for 0.0.0.0. */
function outsideAddresses(bind) {
  if (bind && bind !== '0.0.0.0') return [bind];
  const all = Object.values(networkInterfaces()).flatMap((list) => list ?? []);
  return ['127.0.0.1', ...all.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address)];
}

/**
 * Runs the checks of one installation and logs one line each. `env` is the parsed stack/suite.env. Returns true when
 * nothing internal is reachable.
 */
export async function check({ project, envFile, env, log = console.log }) {
  let ok = true;
  const fail = (line) => {
    ok = false;
    log(`  FAIL ${line}`);
  };
  const compose = (args, input) =>
    spawnSync(
      'docker',
      ['compose', '-p', project, '--env-file', envFile, '-f', join(root, 'stack', 'compose.yaml'), ...args],
      {
        encoding: 'utf8',
        input,
      },
    );

  // 1. What Docker publishes.
  const ps = compose(['ps', '--format', 'json']);
  const containers = ps.stdout
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const tunnel = env.TUNAKO_PROXY === 'cloudflare';
  const forbidden = tunnelPublished(containers, env);
  for (const line of forbidden) fail(`${line}   (nothing may be published in Cloudflare Tunnel mode)`);
  if (tunnel) {
    const cloudflared = containers.find((c) => c.Service === 'cloudflared');
    if (cloudflared?.State !== 'running' || cloudflared.Health !== 'healthy')
      fail(
        `cloudflared is ${cloudflared ? `${cloudflared.State} (${cloudflared.Health || 'no healthcheck'})` : 'not started'}: the tunnel is down`,
      );
    else log('  ok   cloudflared: running, the tunnel has a connection to Cloudflare');
    if (!forbidden.length)
      log('  ok   nothing is published on this machine (expected in Cloudflare Tunnel mode)');
  }
  for (const c of containers) {
    for (const p of c.Publishers ?? []) {
      if (!p.PublishedPort) continue;
      if (tunnel) continue;
      const line = `${c.Service.padEnd(10)} ${p.URL || '*'}:${p.PublishedPort}/${p.Protocol} -> ${p.TargetPort}`;
      if (INTERNAL.includes(c.Service)) fail(`${line}   (an internal service is published)`);
      else log(`  ok   ${line}`);
    }
  }
  const hidden = INTERNAL.filter(
    (s) =>
      containers.some((c) => c.Service === s) &&
      !containers.some((c) => c.Service === s && (c.Publishers ?? []).some((p) => p.PublishedPort)),
  );
  log(`  ok   not published: ${hidden.join(', ') || 'none'}`);

  // 2. What answers where the ports are bound.
  const hosts = outsideAddresses(env.TUNAKO_BIND);
  for (const host of hosts) {
    const answering = [];
    const ports = tunnel ? [...INTERNAL_PORTS, ...PUBLIC_PORTS] : INTERNAL_PORTS;
    for (const port of ports) if (await open(host, port)) answering.push(port);
    if (answering.length)
      fail(
        `${host} answers on ${answering.join(', ')}, the ports of the ${tunnel ? 'apps and ' : ''}internal services`,
      );
    else log(`  ok   ${host}: nothing answers on ${ports.join(', ')}`);
  }

  // 3. PostgreSQL over the network with no password. `-w` never asks for one; POSTGRES_PASSWORD is not PGPASSWORD.
  if (containers.some((c) => c.Service === 'postgres' && c.State === 'running')) {
    // Through the container's own network address: the image trusts its loopback (initdb's default), not the network.
    const psql = compose([
      'exec',
      '-T',
      'postgres',
      'sh',
      '-c',
      'psql -h "$(hostname -i)" -U postgres -w -tAc "select 1"',
    ]);
    if (psql.status === 0)
      fail('postgres accepts a connection with no password (an old data volume made with trust?)');
    else log('  ok   postgres refuses a connection with no password');
  }

  // What is NOT protected yet, said every time: a check that only says "ok" would hide it.
  if (env.TUNAKO_SERVICE_KEYS !== 'on')
    log(
      '  note NATS, OpenFGA and Meilisearch have no credentials on the stack network (TUNAKO_SERVICE_KEYS=off: the kit cannot present them yet)',
    );
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const envFile = process.env.TUNAKO_SUITE_ENV_FILE ?? join(root, 'stack', 'suite.env');
  if (!existsSync(envFile)) {
    console.error(`${envFile} does not exist: run \`npm run suite:up\` first`);
    process.exit(1);
  }
  const env = Object.fromEntries(
    readFileSync(envFile, 'utf8')
      .split('\n')
      .filter((l) => l.includes('=') && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
  console.log('what is reachable from outside the Docker network:');
  process.exitCode = (await check({
    project: process.env.TUNAKO_SUITE_PROJECT ?? 'tunako-suite',
    envFile,
    env,
  }))
    ? 0
    : 1;
}
