// Stops what up-suite.mjs started: the fakes (by pid), and the containers and volumes of the `tunako-e2e` project.

import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readState, runDir, stateFile } from './stack.mjs';

if (!existsSync(stateFile)) {
  console.log('nothing to stop');
  process.exit(0);
}
const state = readState();
for (const [name, pid] of Object.entries(state.pids)) {
  try {
    process.kill(-pid, 'SIGTERM');
    console.log(`stopped ${name} (${pid})`);
  } catch {
    // already gone
  }
}
console.log('removing the containers and volumes of the compose project tunako-e2e (not tunako-suite)');
spawnSync('docker', ['compose', '-p', 'tunako-e2e', 'down', '--volumes', '--remove-orphans'], {
  stdio: 'inherit',
});
rmSync(stateFile);
rmSync(join(runDir, 'people'), { recursive: true, force: true });
rmSync(join(runDir, 'suite.env'), { force: true });
rmSync(join(runDir, 'suite.state.json'), { force: true });
