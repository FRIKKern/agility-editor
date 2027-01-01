// Who owns the author's words while the page saves, loads, undoes or changes size (docs/TEXT-OWNER.md): runs every case
// in a real Chrome, on Agility's own page and in an app, and says which hold. One line of JSON for each case is kept in
// text-owner/lines.jsonl under AGILITY_EVIDENCE_DIR, or in a folder that is printed.
//   node scripts/text-owner.mjs                 red when any case is red
//   node scripts/text-owner.mjs --known         red when a case is red that is not listed in
//                                               test-support/text-owner-today, or is wrong in another way than it says
//                                               there. A case that passes and is still listed is red too: the list only
//                                               shrinks.
//   node scripts/text-owner.mjs --only <name>   only the cases whose name fits this pattern, such as "^Undo.* app$"
//   node scripts/text-owner.mjs --part 1/2      every second case, and --part 2/2 the others: CI runs one job for each
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';
import { against } from '../test-support/text-owner-list.mjs';
import { writeOneFile } from './lib/one-file.mjs';

const TODAY = 'test-support/text-owner-today';
const { values: { known, only, part } } = parseArgs({
  options: { known: { type: 'boolean' }, only: { type: 'string' }, part: { type: 'string' } },
});
const env = { ...process.env, ...(only && { TEXT_OWNER_ONLY: only }), ...(part && { TEXT_OWNER_PART: part }) };
const kept = process.env.AGILITY_EVIDENCE_DIR;
const out = kept ? resolve(kept, 'text-owner') : mkdtempSync(join(tmpdir(), 'text-owner-'));
const lines = join(out, 'lines.jsonl');
mkdirSync(out, { recursive: true });
rmSync(lines, { force: true });
// Most cases open Agility's own page, each from a server of its own. They get its scripts as one file, as the tests do.
const own = mkdtempSync(join(tmpdir(), 'text-owner-page-')), page = join(own, 'page.json');
await writeOneFile(process.cwd(), page);
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'scripts/text-owner-run.mjs'],
  { stdio: 'inherit', env: { ...env, TEXT_OWNER_OUT: out, AGILITY_KEEP_FILES: '1', AGILITY_ONE_FILE: page } });
rmSync(own, { recursive: true, force: true });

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
