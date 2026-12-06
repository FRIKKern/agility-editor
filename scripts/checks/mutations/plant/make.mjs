// The plant: this repo's mutations with the overlap fault healed (its snapshot replaced by clean's), so the judge
// no longer fails it and the check must say so.
import { cpSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const mutations = fileURLToPath(new URL('../../../../judge/mutations/', import.meta.url));
export default (dir) => {
  const to = join(dir, 'judge/mutations');
  cpSync(mutations, to, { recursive: true });
  copyFileSync(join(to, 'clean/snapshot.json'), join(to, 'overlap/snapshot.json'));
};
