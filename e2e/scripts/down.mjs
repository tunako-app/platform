// Stops what up.mjs started (by pid), drops the run's databases and its NATS stream.
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { jetstreamManager } from '@nats-io/jetstream';
import { connect } from '@nats-io/transport-node';
import pg from 'pg';
import { engines, pgAdminUrl, readState, runDir, services, stateFile } from './stack.mjs';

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
await dropStalwartDomain(state.mailDomain);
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

/**
 * Mail made accounts on the run's own domain in Stalwart, which outlives the run: removes the accounts, the lists
 * and the domain (all of them carry the domain's id), so the shared mail server does not fill up. Best effort.
 */
async function dropStalwartDomain(domain) {
  if (!domain) return;
  try {
    const file = join(services.mail.dir, '.env.dev');
    const password = readFileSync(file, 'utf8').match(/^STALWART_ADMIN_PASSWORD=(.*)$/m)?.[1];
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
    const all = (type) => call(`x:${type}/get`, { ids: null, properties: ['name', 'domainId'] });
    const dom = (await all('Domain')).list.find((d) => d.name === domain);
    if (!dom) return;
    for (const type of ['Account', 'MailingList']) {
      const ids = (await all(type)).list.filter((x) => x.domainId === dom.id).map((x) => x.id);
      if (ids.length) await call(`x:${type}/set`, { destroy: ids });
    }
    await call('x:Domain/set', { destroy: [dom.id] });
    console.log(`removed ${domain} from Stalwart`);
  } catch (err) {
    console.warn(`could not clean Stalwart: ${err.message}`);
  }
}
