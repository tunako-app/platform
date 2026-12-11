// Idempotent seed: OpenFGA store + model + base tuples, Meilisearch index settings.
// Safe to rerun: the second run reports everything unchanged. Uses plain fetch, no dependency.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FGA = process.env.OPENFGA_URL ?? 'http://127.0.0.1:4180';
const MEILI = process.env.MEILI_URL ?? 'http://127.0.0.1:4177';
const STORE_NAME = process.env.OPENFGA_STORE_NAME ?? 'tunako-poc';

async function call(method, url, body, okStatuses = [200]) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!okStatuses.includes(res.status)) throw new Error(`${method} ${url} -> ${res.status} ${text}`);
  return { status: res.status, json };
}

/** Drops null and empty-string values so the server's normalised model compares equal to ours. */
function clean(v) {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      const c = clean(v[k]);
      if (c === null || c === undefined || c === '') continue;
      out[k] = c;
    }
    return out;
  }
  return v;
}

async function seedFga() {
  // Store
  const { json: list } = await call('GET', `${FGA}/stores`);
  let store = list.stores.find((s) => s.name === STORE_NAME);
  if (store) console.log(`openfga: store ${STORE_NAME} exists (${store.id})`);
  else {
    ({ json: store } = await call('POST', `${FGA}/stores`, { name: STORE_NAME }, [200, 201]));
    console.log(`openfga: store ${STORE_NAME} created (${store.id})`);
  }
  const base = `${FGA}/stores/${store.id}`;

  // Model: write a new version only when the latest one differs.
  const model = clean(JSON.parse(readFileSync(join(root, 'infra/openfga/model.json'), 'utf8')));
  const { json: models } = await call('GET', `${base}/authorization-models?page_size=1`);
  const latest = models.authorization_models[0];
  const same =
    latest &&
    JSON.stringify(
      clean({ schema_version: latest.schema_version, type_definitions: latest.type_definitions }),
    ) === JSON.stringify(model);
  if (same) console.log(`openfga: model unchanged (${latest.id})`);
  else {
    const { json } = await call('POST', `${base}/authorization-models`, model, [200, 201]);
    console.log(`openfga: model written (${json.authorization_model_id})`);
  }

  // Base tuples
  const tuples = [
    ['user:alice', 'member', 'organization:acme'],
    ['user:bob', 'member', 'organization:acme'],
    ['user:carol', 'member', 'organization:acme'],
    // #general: everyone (via the organization)
    ['organization:acme', 'org', 'channel:general'],
    // #direction: alice and bob only, carol is NOT in it
    ['user:alice', 'member', 'channel:direction'],
    ['user:bob', 'member', 'channel:direction'],
  ];
  let written = 0;
  let existing = 0;
  for (const [user, relation, object] of tuples) {
    const res = await fetch(`${base}/write`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ writes: { tuple_keys: [{ user, relation, object }] } }),
    });
    if (res.ok) written++;
    else {
      const err = await res.json();
      if (/already exist/i.test(err.message ?? '')) existing++;
      else throw new Error(`write ${user} ${relation} ${object}: ${res.status} ${JSON.stringify(err)}`);
    }
  }
  console.log(`openfga: tuples written ${written}, already present ${existing}`);
}

async function seedMeili() {
  const desired = {
    searchableAttributes: ['title', 'text'],
    filterableAttributes: ['app', 'type', 'state'],
    displayedAttributes: ['*'],
  };
  const wait = async (taskUid) => {
    for (;;) {
      const { json } = await call('GET', `${MEILI}/tasks/${taskUid}`);
      if (json.status === 'succeeded') return;
      if (json.status === 'failed')
        throw new Error(`meili task ${taskUid} failed: ${JSON.stringify(json.error)}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const idx = await call('GET', `${MEILI}/indexes/objects`, undefined, [200, 404]);
  if (idx.status === 404) {
    const { json } = await call(
      'POST',
      `${MEILI}/indexes`,
      { uid: 'objects', primaryKey: 'id' },
      [200, 201, 202],
    );
    await wait(json.taskUid);
    console.log('meilisearch: index objects created');
  } else console.log('meilisearch: index objects exists');
  const { json: cur } = await call('GET', `${MEILI}/indexes/objects/settings`);
  const unchanged = Object.entries(desired).every(([k, v]) => JSON.stringify(cur[k]) === JSON.stringify(v));
  if (unchanged) console.log('meilisearch: settings unchanged');
  else {
    const { json } = await call('PATCH', `${MEILI}/indexes/objects/settings`, desired, [200, 202]);
    await wait(json.taskUid);
    console.log('meilisearch: settings updated');
  }
}

await seedFga();
await seedMeili();
console.log('seed done');
