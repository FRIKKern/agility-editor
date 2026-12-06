// Every owner correction is enforced: each row of feel/CORRECTIONS.md names, in its Check column, a check that
// exists (scripts/checks/<name>.mjs) or a law in feel/laws.json. A correction with no check is only a note, and fails.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export default {
  name: 'corrections',
  budgetMs: 2000,
  emptyOk: 'no owner correction has been recorded in this repository yet',
  plantExpect: [/names no check/, /no check or law called no-such-check/],
  run(root) {
    const file = join(root, 'feel/CORRECTIONS.md');
    if (!existsSync(file)) return { inputs: 0, failures: ['feel/CORRECTIONS.md is missing'] };
    const lawsFile = join(root, 'feel/laws.json');
    const laws = new Set(existsSync(lawsFile) ? JSON.parse(readFileSync(lawsFile, 'utf8')).map((l) => l.id) : []);
    const rows = readFileSync(file, 'utf8').split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*(Date|-)/.test(l));
    const failures = [];
    for (const row of rows) {
      const cells = row.split('|').slice(1, -1).map((c) => c.trim());
      const check = (cells[2] ?? '').replace(/`/g, '');
      if (!check) { failures.push(`${cells[0] ?? '?'}: ${cells[1] ?? ''} names no check`); continue; }
      if (!existsSync(join(root, 'scripts/checks', `${check}.mjs`)) && !laws.has(check)) {
        failures.push(`${cells[0]}: no check or law called ${check}`);
      }
    }
    return { inputs: rows.length, failures };
  },
};
