// A known miss is a law's failure accepted for a short, measured while: feel/known-misses.json rows
// { id, law, size: { value, unit }, kind, expires, reason }. The size has a unit, the kind is frozen, unsteady or
// needs-save, and the expiry is at most 14 days out. An expired miss fails: it goes back to the owner, never renews
// itself. The law must exist.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const KINDS = ['frozen', 'unsteady', 'needs-save'];
const DAY = 86400000;

export default {
  name: 'known-misses',
  budgetMs: 2000,
  emptyOk: 'no law has an accepted miss yet; an empty list is the goal state',
  plantExpect: [/has no size with a unit/, /kind .* is not one of/, /expired on 2000-01-01/, /more than 14 days out/,
    /no such law/],
  run(root, now = Date.now()) {
    const file = join(root, 'feel/known-misses.json');
    if (!existsSync(file)) return { inputs: 0, failures: ['feel/known-misses.json is missing'] };
    const rows = JSON.parse(readFileSync(file, 'utf8'));
    const lawsFile = join(root, 'feel/laws.json');
    const laws = new Set(existsSync(lawsFile) ? JSON.parse(readFileSync(lawsFile, 'utf8')).map((l) => l.id) : []);
    const failures = [];
    for (const r of rows) {
      const id = r.id ?? '(no id)';
      if (!(Number.isFinite(r.size?.value) && typeof r.size?.unit === 'string' && r.size.unit)) {
        failures.push(`${id}: has no size with a unit`);
      }
      if (!KINDS.includes(r.kind)) failures.push(`${id}: kind ${r.kind} is not one of ${KINDS.join(', ')}`);
      if (!laws.has(r.law)) failures.push(`${id}: no such law ${r.law}`);
      const t = Date.parse(`${r.expires}T23:59:59Z`);
      const dated = /^\d{4}-\d{2}-\d{2}$/.test(r.expires ?? '') && !Number.isNaN(t);
      if (!dated) failures.push(`${id}: expires is not a date`);
      else if (t < now) failures.push(`${id}: expired on ${r.expires}; the owner decides, it never renews itself`);
      else if (t - now > 14 * DAY) failures.push(`${id}: expires more than 14 days out`);
      if (!(typeof r.reason === 'string' && r.reason.length >= 20)) failures.push(`${id}: needs a reason`);
    }
    return { inputs: rows.length, failures };
  },
};
