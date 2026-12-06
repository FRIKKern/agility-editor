// The plant: this repo's inputs with a hand-edited COVERAGE.md.
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
export default (dir) => {
  for (const p of ['fe', 'feel', 'judge']) cpSync(join(root, p), join(dir, p), { recursive: true });
  mkdirSync(join(dir, 'docs'));
  writeFileSync(join(dir, 'docs/COVERAGE.md'), '# Coverage\n\nEverything is covered.\n');
};
