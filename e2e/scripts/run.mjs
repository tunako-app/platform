// `npm test`: a fresh organisation (up), the Playwright suite, then everything stopped again (down).
// The exit code is the suite's. Extra arguments go to Playwright: `npm test -- --grep leave`.
import { spawnSync } from 'node:child_process';
import { e2eDir } from './stack.mjs';

const node = (args) => spawnSync(process.execPath, args, { cwd: e2eDir, stdio: 'inherit' });

if (node(['scripts/up.mjs']).status !== 0) process.exit(1);
const tests = spawnSync('npx', ['playwright', 'test', ...process.argv.slice(2)], {
  cwd: e2eDir,
  stdio: 'inherit',
});
node(['scripts/down.mjs']);
process.exit(tests.status ?? 1);
