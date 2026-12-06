// The plant: a second stylesheet, and layout.css over the ratchet's byte ceiling.
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default (dir) => {
  copyFileSync(fileURLToPath(new URL('../../../../ratchet.json', import.meta.url)), join(dir, 'ratchet.json'));
  mkdirSync(join(dir, 'src/chrome'), { recursive: true });
  writeFileSync(join(dir, 'src/chrome/extra.css'), '.a { display: grid; }\n');
  writeFileSync(join(dir, 'src/chrome/layout.css'), '.b { display: grid; }\n'.repeat(400));
};
