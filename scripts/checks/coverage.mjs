// Every Fluid Editor parity item has exactly one coverage row: covered by a law that exists here, planned for a
// milestone as a named law or module (an accepted limit: a planned row does not expire yet, and a covered row is
// trusted to name the law that really enforces it), out of scope with a reason, or waiting for Fluid Editor
// (its partial items).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readCoverage } from '../lib/coverage.mjs';

export default {
  name: 'coverage',
  budgetMs: 2000,
  plantExpect: [/no coverage row/, /which is not a law or check here/, /cannot wait for it/, /needs a reason/,
    /so waiting-fe/, /the index is pinned at/, /listed twice/, /not an item in fe\/index.json/, /is not one of/,
    /needs a milestone/, /planned as what/, /covered by nothing/, /unknown status/],
  run(root) {
    if (!existsSync(join(root, 'fe/index.json'))) return { inputs: 0, failures: [] };
    const { rows, problems } = readCoverage(root);
    return { inputs: rows.length, failures: problems };
  },
};
