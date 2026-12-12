// Stops what up.mjs started (by pid), drops the run's databases and its NATS stream.
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { jetstreamManager } from '@nats-io/jetstream';
import { connect } from '@nats-io/transport-node';
import pg from 'pg';
import { pgAdminUrl, readState, runDir, stateFile } from './stack.mjs';

if (!existsSync(stateFile)) {
  console.log('nothing to stop');
  process.exit(0);
}
const state = readState();
for (const [app, pid] of Object.entries(state.pids)) {
  try {
    process.kill(-pid, 'SIGTERM');
    console.log(`stopped ${app} (${pid})`);
  } catch {
    // already gone
  }
}
await new Promise((r) => setTimeout(r, 1500));
const admin = new pg.Client({ connectionString: pgAdminUrl });
await admin.connect();
for (const db of state.databases) await admin.query(`DROP DATABASE IF EXISTS "${db}" WITH (FORCE)`);
await admin.end();
// The run's own JetStream stream goes too, or every run would leave its events in the shared NATS.
const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://127.0.0.1:5122' });
await (await jetstreamManager(nc)).streams.delete(`E2E${state.run.toUpperCase()}`).catch(() => undefined);
await nc.close();
rmSync(stateFile);
rmSync(join(runDir, 'people'), { recursive: true, force: true });
console.log(`dropped ${state.databases.length} databases of ${state.org}`);
