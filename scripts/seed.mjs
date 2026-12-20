// Idempotent seed of the shared services: the OpenFGA store `tunako` with its authorization model,
// and the Meilisearch index settings the hub expects. No demo data. Safe to run twice: the second run
// changes nothing. Plain fetch, no dependency. `npm run seed` (the stack's `seed` service runs it too).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FGA = process.env.OPENFGA_URL ?? 'http://127.0.0.1:5180';
const MEILI = process.env.MEILI_URL ?? 'http://127.0.0.1:5177';
const STORE_NAME = process.env.OPENFGA_STORE_NAME ?? 'tunako';
const INDEX = process.env.MEILI_INDEX ?? 'objects';

// Set by the suite once the shared services ask for keys (stack/compose.service-keys.yaml); empty in development.
const key = (url) => (url.startsWith(FGA) ? process.env.OPENFGA_API_KEY : process.env.MEILI_MASTER_KEY);

async function call(method, url, body, okStatuses = [200]) {
  const res = await fetch(url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key(url) ? { authorization: `Bearer ${key(url)}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!okStatuses.includes(res.status)) throw new Error(`${method} ${url} -> ${res.status} ${text}`);
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

/** Drops null and empty values so the model the server returns compares equal to the file. */
function clean(v) {
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === 'object') {
    const out = {};
    for (const k of Object.keys(v).sort()) {
      const c = clean(v[k]);
      if (c !== null && c !== undefined && c !== '') out[k] = c;
    }
    return out;
  }
  return v;
}

async function seedFga() {
  const { json: list } = await call('GET', `${FGA}/stores`);
  let store = list.stores.find((s) => s.name === STORE_NAME);
  if (store) console.log(`openfga: store ${STORE_NAME} exists (${store.id})`);
  else {
    ({ json: store } = await call('POST', `${FGA}/stores`, { name: STORE_NAME }, [200, 201]));
    console.log(`openfga: store ${STORE_NAME} created (${store.id})`);
  }
  const base = `${FGA}/stores/${store.id}`;

  // A new model version is written only when the latest one differs from stack/openfga/model.json.
  const model = clean(JSON.parse(readFileSync(join(root, 'stack/openfga/model.json'), 'utf8')));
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
}

async function waitForTask(taskUid) {
  for (;;) {
    const { json } = await call('GET', `${MEILI}/tasks/${taskUid}`);
    if (json.status === 'succeeded') return;
    if (json.status === 'failed')
      throw new Error(`meili task ${taskUid} failed: ${JSON.stringify(json.error)}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// The same settings as Meili.ensureIndex in services/hub/src/meili.ts.
async function seedMeili() {
  const desired = {
    searchableAttributes: ['title', 'text'],
    filterableAttributes: ['app', 'type', 'state'],
    displayedAttributes: ['*'],
  };
  const index = `${MEILI}/indexes/${INDEX}`;
  const found = await call('GET', index, undefined, [200, 404]);
  if (found.status === 404) {
    const { json } = await call(
      'POST',
      `${MEILI}/indexes`,
      { uid: INDEX, primaryKey: 'id' },
      [200, 201, 202],
    );
    await waitForTask(json.taskUid);
    console.log(`meilisearch: index ${INDEX} created`);
  } else console.log(`meilisearch: index ${INDEX} exists`);
  const { json: current } = await call('GET', `${index}/settings`);
  if (Object.entries(desired).every(([k, v]) => JSON.stringify(current[k]) === JSON.stringify(v))) {
    console.log('meilisearch: settings unchanged');
    return;
  }
  const { json } = await call('PATCH', `${index}/settings`, desired, [200, 202]);
  await waitForTask(json.taskUid);
  console.log('meilisearch: settings updated');
}

await seedFga();
await seedMeili();
console.log('seed done');
