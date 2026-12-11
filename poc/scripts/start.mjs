#!/usr/bin/env node
// Starts id, chat, tasks, drive and hub from their builds with prefixed logs; Ctrl-C stops them all.
// A service whose build is missing is skipped with a warning (run `npm run build` first).
// Infra (`npm run infra:up`) and the seed (`npm run seed`) must have run; services wait for the
// OpenFGA store, Postgres and NATS at boot.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const services = [
  { name: 'id', entry: 'src/main.mjs', color: 36 },
  { name: 'chat', entry: 'dist/main.js', color: 31 },
  { name: 'tasks', entry: 'dist/main.js', color: 33 },
  { name: 'drive', entry: 'dist/main.js', color: 32 },
  { name: 'hub', entry: 'dist/main.js', color: 35 },
];
const only = process.argv.slice(2);
const children = [];
let stopping = false;

const prefix = (s) => `\x1b[${s.color}m[${s.name.padEnd(5)}]\x1b[0m`;

for (const s of services) {
  if (only.length > 0 && !only.includes(s.name)) continue;
  const cwd = join(root, 'apps', s.name);
  if (!existsSync(join(cwd, s.entry))) {
    console.warn(`${prefix(s)} skipped: apps/${s.name}/${s.entry} is missing (run \`npm run build\`)`);
    continue;
  }
  const child = spawn(process.execPath, [s.entry], {
    cwd,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.push(child);
  for (const stream of [child.stdout, child.stderr]) {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) console.log(`${prefix(s)} ${line}`);
    });
  }
  child.on('exit', (code, signal) => {
    if (!stopping) console.error(`${prefix(s)} exited (${signal ?? code})`);
  });
}

if (children.length === 0) {
  console.error('nothing to start');
  process.exit(1);
}

function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) c.kill('SIGTERM');
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
Promise.all(children.map((c) => new Promise((r) => c.on('exit', r)))).then(() => process.exit(0));
