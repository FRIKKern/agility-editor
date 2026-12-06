// Every owner correction is enforced: each row of feel/CORRECTIONS.md names, in its Check column, a check that
// exists (scripts/checks/<name>.mjs) or a law in feel/laws.json. A correction with no check is only a note, and fails.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export default {
  name: 'corrections',
  budgetMs: 2000,
  emptyOk: 'no owner correction has been recorded in this repository yet',
  plantExpect: [/names no check/, /no check or law called no-such-check/, /no check or law called \.\.\/lib\/js-code/,
    /an escaped pipe/],
  run(root) {
    const file = join(root, 'feel/CORRECTIONS.md');
    if (!existsSync(file)) return { inputs: 0, failures: ['feel/CORRECTIONS.md is missing'] };
    const lawsFile = join(root, 'feel/laws.json');
    const laws = new Set(existsSync(lawsFile) ? JSON.parse(readFileSync(lawsFile, 'utf8')).map((l) => l.id) : []);
    // Every line of the table after its header and divider is a row, with or without its leading pipe; cells split
    // on unescaped pipes only.
    const lines = readFileSync(file, 'utf8').split('\n');
    const head = lines.findIndex((l) => /^\|?\s*Date\s*\|/.test(l));
    const rows = [];
    for (let i = head + 2; head >= 0 && i < lines.length && lines[i].includes('|'); i++) rows.push(lines[i]);
    const failures = [];
    for (const row of rows) {
      const cells = row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
      const check = (cells[2] ?? '').replace(/`/g, '');
      if (!check) { failures.push(`${cells[0] ?? '?'}: ${cells[1] ?? ''} names no check`); continue; }
      const safe = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(check);
      if (!(safe && existsSync(join(root, 'scripts/checks', `${check}.mjs`))) && !laws.has(check)) {
        failures.push(`${cells[0]}: no check or law called ${check}`);
      }
    }
    return { inputs: rows.length, failures };
  },
};
