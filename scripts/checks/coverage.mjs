// Every Fluid Editor parity item has exactly one coverage row: covered by a law that exists here, planned for a
// milestone as a named law or module, out of scope with a reason, or waiting for Fluid Editor (its partial items).
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readCoverage } from '../lib/coverage.mjs';

export default {
  name: 'coverage',
  budgetMs: 2000,
  plantExpect: [/no coverage row/, /which is not a law here/, /cannot wait for it/, /needs a reason/, /so waiting-fe/],
  run(root) {
    if (!existsSync(join(root, 'fe/index.json'))) return { inputs: 0, failures: [] };
    const { rows, problems } = readCoverage(root);
    return { inputs: rows.length, failures: problems };
  },
};
