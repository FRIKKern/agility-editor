// Every generated doc on disk equals what scripts/gen.mjs makes from its inputs now. A stale or hand-edited doc fails.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS } from '../gen.mjs';

export default {
  name: 'docs-gen',
  budgetMs: 3000,
  plantExpect: [/docs\/COVERAGE\.md: differs from what scripts\/gen\.mjs makes/],
  run(root) {
    const failures = [];
    let inputs = 0;
    for (const [path, { inputs: needs, make }] of Object.entries(DOCS)) {
      if (!needs.every((n) => existsSync(join(root, n)))) continue;
      inputs++;
      const file = join(root, path);
      if (!existsSync(file)) failures.push(`${path}: missing (run node scripts/gen.mjs)`);
      else if (readFileSync(file, 'utf8') !== make(root)) {
        failures.push(`${path}: differs from what scripts/gen.mjs makes`);
      }
    }
    return { inputs, failures };
  },
};
