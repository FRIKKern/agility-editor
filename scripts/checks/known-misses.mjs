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
    if (!Array.isArray(rows)) return { inputs: 0, failures: ['feel/known-misses.json must be an array of misses'] };
    const lawsFile = join(root, 'feel/laws.json');
    const laws = new Set(existsSync(lawsFile) ? JSON.parse(readFileSync(lawsFile, 'utf8')).map((l) => l.id) : []);
    const failures = [];
    for (const r of rows) {
      const id = r.id ?? '(no id)';
      const sized = Number.isFinite(r.size?.value) && r.size.value > 0;
      if (!(sized && typeof r.size?.unit === 'string' && r.size.unit.trim())) {
        failures.push(`${id}: has no size with a unit`);
      }
      if (!KINDS.includes(r.kind)) failures.push(`${id}: kind ${r.kind} is not one of ${KINDS.join(', ')}`);
      if (!laws.has(r.law)) failures.push(`${id}: no such law ${r.law}`);
      // Whole UTC days: a miss may expire today or up to 14 days from today.
      const t = Date.parse(`${r.expires}T00:00:00Z`);
      const real = /^\d{4}-\d{2}-\d{2}$/.test(r.expires ?? '') && !Number.isNaN(t)
        && new Date(t).toISOString().slice(0, 10) === r.expires;
      const today = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z');
      if (!real) failures.push(`${id}: expires is not a real date`);
      else if (t < today) failures.push(`${id}: expired on ${r.expires}; the owner decides, it never renews itself`);
      else if ((t - today) / DAY > 14) failures.push(`${id}: expires more than 14 days out`);
      if (!(typeof r.reason === 'string' && r.reason.trim().length >= 20)) failures.push(`${id}: needs a reason`);
    }
    return { inputs: rows.length, failures };
  },
};
