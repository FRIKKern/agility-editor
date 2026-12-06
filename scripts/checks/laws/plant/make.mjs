// The plant: this repo's feel/ with UNDO-1's planted defect replaced by a corpus file, so that law's check passes
// its own plant.
import { cpSync, readdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const feel = fileURLToPath(new URL('../../../../feel/', import.meta.url));
export default (dir) => {
  cpSync(feel, join(dir, 'feel'), { recursive: true });
  const corpus = join(dir, 'feel/corpus/UNDO-1');
  const first = readdirSync(corpus).filter((f) => f.endsWith('.json')).sort()[0];
  copyFileSync(join(corpus, first), join(dir, 'feel/plants/UNDO-1.json'));
};
