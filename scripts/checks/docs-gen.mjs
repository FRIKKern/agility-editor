// Every generated doc on disk equals what scripts/gen.mjs makes from its inputs now. A stale or hand-edited doc fails,
// and so do inputs it cannot be made from (docs/roadmap.json with a met criterion and no proof file, say).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DOCS } from '../gen.mjs';

export default {
  name: 'docs-gen',
  budgetMs: 3000,
  plantExpect: [/docs\/COVERAGE\.md: differs from what scripts\/gen\.mjs makes/,
    /docs\/brand\/roadmap\.svg: differs from what scripts\/gen\.mjs makes/,
    /docs\/brand\/roadmap-light\.svg: differs from what scripts\/gen\.mjs makes/,
    /docs\/brand\/roadmap-dark\.svg: differs from what scripts\/gen\.mjs makes/],
  run(root) {
    const failures = [];
    let inputs = 0;
    for (const [path, { inputs: needs, make }] of Object.entries(DOCS)) {
      if (!needs.every((n) => existsSync(join(root, n)))) continue;
      inputs++;
      const file = join(root, path);
      let want;
      try { want = make(root); } catch (e) {
        failures.push(`${path}: cannot be made: ${e.message}`);
        continue;
      }
      if (!existsSync(file)) failures.push(`${path}: missing (run node scripts/gen.mjs)`);
      else if (readFileSync(file, 'utf8') !== want) failures.push(`${path}: differs from what scripts/gen.mjs makes`);
    }
    return { inputs, failures };
  },
};
