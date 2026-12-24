// Who owns the author's words while the page saves, loads, undoes or changes size (docs/TEXT-OWNER.md): runs every case
// in a real Chrome, on Agility's own page and in an app, and says which hold. One line of JSON for each case is kept in
// text-owner/lines.jsonl under AGILITY_EVIDENCE_DIR, or in a folder that is printed.
//   node scripts/text-owner.mjs                 red when any case is red
//   node scripts/text-owner.mjs --known         red when a case is red that is not listed in
//                                               test-support/text-owner-today, or is wrong in another way than it says
//                                               there. A case that passes and is still listed is red too: the list only
//                                               shrinks.
//   node scripts/text-owner.mjs --only <name>   only the cases whose name fits this pattern, such as "^Undo.* app$"
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { against } from '../test-support/text-owner-list.mjs';

const TODAY = 'test-support/text-owner-today';
const { values: { known, only } } = parseArgs({ options: { known: { type: 'boolean' }, only: { type: 'string' } } });
const env = { ...process.env, ...(only && { TEXT_OWNER_ONLY: only }) };
const kept = process.env.AGILITY_EVIDENCE_DIR;
const out = kept ? resolve(kept, 'text-owner') : mkdtempSync(join(tmpdir(), 'text-owner-'));
const lines = join(out, 'lines.jsonl');
mkdirSync(out, { recursive: true });
rmSync(lines, { force: true });
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'scripts/text-owner-run.mjs'],
  { stdio: 'inherit', env: { ...env, TEXT_OWNER_OUT: out } });

/** @type {import('../test-support/text-owner-list.mjs').Row[]} */
const rows = existsSync(lines) ? readFileSync(lines, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
const nameOf = (/** @type {{ case: string, at: string }} */ row) => titleOf({ name: row.case, at: row.at });
const planned = casesOf(env).map(titleOf);
const missing = planned.filter((name) => rows.filter((row) => nameOf(row) === name).length !== 1);

console.log('');
for (const name of planned) {
  const row = rows.find((each) => nameOf(each) === name);
  if (row) console.log(`${row.passed ? 'pass' : 'RED '}  ${name}${row.passed ? '' : `: ${row.why.join('; ')}`}`);
}
const red = rows.filter((row) => !row.passed);
console.log(`\n${rows.length - red.length} of ${rows.length} pass. Lines: ${lines}`);
for (const name of missing) console.log(`No single result for ${name}`);
let wrong = red.length;
if (known) {
  // One file for each part of the work, A to E.
  const list = readdirSync(TODAY).flatMap((name) => JSON.parse(readFileSync(join(TODAY, name), 'utf8')));
  const off = against(rows, list, casesOf({}).map(titleOf));
  for (const line of off) console.log(line);
  wrong = off.length;
  if (!wrong) console.log('Red exactly where the list says, and for the reasons it gives.');
}
process.exitCode = wrong || missing.length || !rows.length || run.signal || run.error ? 1 : 0;
// Named in this draft, so that its job runs here, and so few others: 'test-support/text-owner-today/e-lost.json'
