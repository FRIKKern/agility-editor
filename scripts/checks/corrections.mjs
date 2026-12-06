// Every owner correction is enforced: each row of feel/CORRECTIONS.md names, in its Check column, a check that
// exists (scripts/checks/<name>.mjs) or a law in feel/laws.json. A correction with no check is only a note, and fails.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export default {
  name: 'corrections',
  budgetMs: 2000,
  emptyOk: 'no owner correction has been recorded in this repository yet',
  plantExpect: [/names no check/, /no check or law called no-such-check/, /no check or law called \.\.\/lib\/js-code/,
    /2026-12-08: .* names no check/, /2026-12-09: .* names no check/],
  run(root) {
    const file = join(root, 'feel/CORRECTIONS.md');
    if (!existsSync(file)) return { inputs: 0, failures: ['feel/CORRECTIONS.md is missing'] };
    const lawsFile = join(root, 'feel/laws.json');
    const laws = new Set(existsSync(lawsFile) ? JSON.parse(readFileSync(lawsFile, 'utf8')).map((l) => l.id) : []);
    // Every table line in the file after the first header is a row (blank lines and later tables included), with or
    // without its leading pipe; header and divider lines are skipped; cells split on unescaped pipes only.
    const lines = readFileSync(file, 'utf8').split('\n');
    const head = lines.findIndex((l) => /^\|?\s*Date\s*\|/.test(l));
    if (head < 0) return { inputs: 0, failures: ['feel/CORRECTIONS.md has no | Date | Correction | Check | table'] };
    const early = lines.slice(0, head).filter((l) => /^\|/.test(l.trim()));
    if (early.length) return { inputs: 0, failures: ['feel/CORRECTIONS.md has table rows above its header'] };
    const rows = lines.slice(head + 1)
      .filter((l) => l.includes('|') && !/^\|?\s*Date\s*\|/.test(l) && !/^\|?[\s|:-]+\|?\s*$/.test(l));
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
