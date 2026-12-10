// The plant: a scripts/ file of 301 lines, one over 12 KB, and a test-support/ file with a 121-character line.
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default (dir) => {
  copyFileSync(fileURLToPath(new URL('../../../../ratchet.json', import.meta.url)), join(dir, 'ratchet.json'));
  mkdirSync(join(dir, 'scripts'));
  const lines = Array.from({ length: 301 }, (_, i) => `export const v${i} = ${i};`);
  writeFileSync(join(dir, 'scripts/long.mjs'), lines.join('\n') + '\n');
  mkdirSync(join(dir, 'test-support'));
  writeFileSync(join(dir, 'test-support/wide.mjs'), `// ${'x'.repeat(118)}\n`);
  writeFileSync(join(dir, 'scripts/heavy.mjs'), `// ${'y'.repeat(100)}\n`.repeat(130));
};
