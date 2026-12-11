// The one CSS file of the package: no build step, the file is shipped as written.
import { copyFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
copyFileSync(join(root, 'src', 'styles.css'), join(root, 'dist', 'styles.css'));
