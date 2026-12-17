import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export default (root) => writeFileSync(join(root, 'changed.z'), 'src/model/a.js\0judge/b.mjs\0');
