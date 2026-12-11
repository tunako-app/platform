// Regenerates model.json from model.fga (`npm run model:json`). The seed script reads model.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformer } from '@openfga/syntax-transformer';

const dir = dirname(fileURLToPath(import.meta.url));
const json = transformer.transformDSLToJSONObject(readFileSync(join(dir, 'model.fga'), 'utf8'));
writeFileSync(join(dir, 'model.json'), `${JSON.stringify(json, null, 2)}\n`);
console.log('wrote infra/openfga/model.json');
