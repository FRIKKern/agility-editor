// The judge catches every seeded fault: judge/mutations/clean passes, and every other folder fails exactly the law it
// is named after (judge/judge.mjs checkMutations). An empty mutations folder fails.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkMutations } from '../../judge/judge.mjs';

export default {
  name: 'mutations',
  budgetMs: 5000,
  plantExpect: [/overlap: failed \[\]/],
  run(root) {
    const dir = join(root, 'judge/mutations');
    if (!existsSync(dir)) return { inputs: 0, failures: [] };
    const { names, problems } = checkMutations(dir);
    return { inputs: names.length, failures: problems };
  },
};
