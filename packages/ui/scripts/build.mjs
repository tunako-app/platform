// The package is CSS, fonts and JSON: building is copying src/ to dist/.
import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
rmSync(join(root, 'dist'), { recursive: true, force: true });
cpSync(join(root, 'src'), join(root, 'dist'), { recursive: true });
