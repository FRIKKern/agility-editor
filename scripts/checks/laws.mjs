// Every feel law holds on its corpus and fails on its own planted defect (feel/check.mjs does the work), and the
// laws file is not empty.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkAll } from '../../feel/check.mjs';

export default {
  name: 'laws',
  budgetMs: 5000,
  plantExpect: [/check passes its own plant/],
  run(root) {
    const dir = join(root, 'feel');
    if (!existsSync(join(dir, 'laws.json'))) return { inputs: 0, failures: [] };
    const verdicts = checkAll(dir);
    const failures = verdicts.flatMap((v) => (v.ok ? [] : v.reasons.map((r) => `${v.id}: ${r}`)));
    return { inputs: verdicts.length, failures };
  },
};
