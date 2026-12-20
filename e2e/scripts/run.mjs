// `npm test`: a fresh organisation (up), the Playwright suite, then everything stopped again (down).
// `npm run test:suite` does the same against the containers of the suite stack (E2E_MODE=suite).
// The exit code is the suite's. Extra arguments go to Playwright: `npm test -- --grep leave`.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { e2eDir } from './stack.mjs';

const suite = process.env.E2E_MODE === 'suite';
const node = (args) => spawnSync(process.execPath, args, { cwd: e2eDir, stdio: 'inherit' });

if (node([suite ? 'scripts/up-suite.mjs' : 'scripts/up.mjs']).status !== 0) process.exit(1);
// Node does not resolve `<app>.tunako.localhost` (browsers do): the tests' own `fetch` is taught it.
const env = suite
  ? {
      ...process.env,
      NODE_OPTIONS: `-r ${join(e2eDir, 'scripts', 'localhost-dns.cjs')} ${process.env.NODE_OPTIONS ?? ''}`,
    }
  : process.env;
const tests = spawnSync('npx', ['playwright', 'test', ...process.argv.slice(2)], {
  cwd: e2eDir,
  stdio: 'inherit',
  env,
});
node([suite ? 'scripts/down-suite.mjs' : 'scripts/down.mjs']);
process.exit(tests.status ?? 1);
