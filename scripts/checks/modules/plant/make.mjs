// The plant: a scripts/ file that does not parse, one importing a name its module does not export, one importing a
// file that is not there, and one importing one module more than ratchet.json's ceiling (13 today).
import { writeFileSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default (dir) => {
  const ratchet = fileURLToPath(new URL('../../../../ratchet.json', import.meta.url));
  copyFileSync(ratchet, join(dir, 'ratchet.json'));
  const over = JSON.parse(readFileSync(ratchet, 'utf8')).imports + 1;
  mkdirSync(join(dir, 'scripts/dep'), { recursive: true });
  const put = (f, text) => writeFileSync(join(dir, 'scripts', f), text);
  put('broken.mjs', 'export const a = ;\n');
  put('lib.mjs', 'export const here = 1;\n');
  put('asks.mjs', "import { missing } from './lib.mjs';\nexport default missing;\n");
  put('lost.mjs', "import './gone.mjs';\n");
  const deps = Array.from({ length: over }, (_, i) => `dep/d${i}.mjs`);
  for (const d of deps) put(d, 'export {};\n');
  put('many.mjs', deps.map((d) => `import './${d}';`).join('\n') + '\n');
};
