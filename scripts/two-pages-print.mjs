// The rows of scripts/two-pages*.mjs as tables, main beside the branch.
import { readFileSync } from 'node:fs';
const rows = readFileSync(process.argv[2], 'utf8').trim().split('\n').map((line) => JSON.parse(line));
const of = (/** @type {string} */ part) => rows.filter((row) => row.part === part);
const print = (/** @type {any[]} */ cells) => console.log(`| ${cells.join(' | ')} |`);
console.log('\nPAGES');
print(['tree', 'surface', 'numbers', 'words of the other page', 'seen']);
for (const r of of('pages')) print([r.tree, r.surface, r.numbers, r.found.length ? r.found.join('; ') : 'none',
  JSON.stringify(r.seen)]);
console.log('\nTYPING: letters lost on the page and in what is stored');
print(['tree', 'surface', 'answer ms', 'key ms', 'real pace', 'lost: page', 'lost: stored', 'extra', 'saves', 'status',
  'warns', 'shown']);
for (const r of of('typing')) print([r.tree, r.surface, r.delay, r.gap, r.pace, r.page.lost, r.stored.lost,
  r.page.extra, r.saves, r.status, r.warns, r.shown]);
console.log('\nWRONG');
print(['tree', 'surface', 'what', 'lost', 'extra', 'warns', 'status', 'open box', 'shown']);
for (const r of of('wrong')) print([r.tree, r.surface, r.what, r.page.lost, r.page.extra, r.warns,
  r.status.replace(/\n/g, ' '), JSON.stringify(r.openBox), r.shown]);
