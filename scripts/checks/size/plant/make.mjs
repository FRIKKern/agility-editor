// The plant: a scripts/ file of 301 lines, one of them 121 characters long, and a file over 12 KB.
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default (dir) => {
  copyFileSync(fileURLToPath(new URL('../../../../ratchet.json', import.meta.url)), join(dir, 'ratchet.json'));
  mkdirSync(join(dir, 'scripts'));
  const lines = Array.from({ length: 301 }, (_, i) => `export const v${i} = ${i};`);
  lines[0] = `// ${'x'.repeat(118)}`;
  writeFileSync(join(dir, 'scripts/long.mjs'), lines.join('\n') + '\n');
  writeFileSync(join(dir, 'scripts/heavy.mjs'), `// ${'y'.repeat(100)}\n`.repeat(130));
};
