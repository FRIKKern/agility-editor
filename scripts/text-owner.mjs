// Who owns the author's words while the page saves, loads, undoes or changes size (docs/TEXT-OWNER.md): runs every case
// in a real Chrome, on Agility's own page and in an app, and says which hold. One line of JSON for each case is kept in
// text-owner/lines.jsonl under AGILITY_EVIDENCE_DIR, or in a folder that is printed.
//   node scripts/text-owner.mjs                 red when any case is red
//   node scripts/text-owner.mjs --known         red when a case is red that test-support/text-owner-today.json does not
//                                               list, or is wrong in another way than it says there. A case that passes
//                                               and is still listed is red too: the list only shrinks.
//   node scripts/text-owner.mjs --box rich      the same cases on Agility's own page, with the box for formatted text
//                                               (src/canvas/rich-text.js) in place of the plain one
//   node scripts/text-owner.mjs --only <name>   only the cases whose name fits this pattern, such as "^Undo.* app$"
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { casesOf, titleOf } from '../test-support/text-owner-cases.mjs';

const { values: { known, only, box } } = parseArgs({ options: { known: { type: 'boolean' }, only: { type: 'string' },
  box: { type: 'string' } } });
if (box !== undefined && box !== 'rich') throw new Error(`No such box: ${box}`);
const env = { ...process.env, ...(only && { TEXT_OWNER_ONLY: only }), ...(box && { TEXT_OWNER_BOX: box }) };
const kept = process.env.AGILITY_EVIDENCE_DIR;
const out = kept ? resolve(kept, 'text-owner') : mkdtempSync(join(tmpdir(), 'text-owner-'));
const lines = join(out, 'lines.jsonl');
mkdirSync(out, { recursive: true });
rmSync(lines, { force: true });
const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'scripts/text-owner-run.mjs'],
  { stdio: 'inherit', env: { ...env, TEXT_OWNER_OUT: out } });

/** @typedef {{ case: string, at: string, passed: boolean, why: string[] }} Row */
/** @type {Row[]} */
const rows = existsSync(lines) ? readFileSync(lines, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
const nameOf = (/** @type {{ case: string, at: string }} */ row) => titleOf({ name: row.case, at: row.at });
const planned = casesOf(env).map(titleOf);
const missing = planned.filter((name) => rows.filter((row) => nameOf(row) === name).length !== 1);
/** @type {{ red: { case: string, at: string[], fails: string[], row: number, why: string }[] }} */
const list = JSON.parse(readFileSync('test-support/text-owner-today.json', 'utf8'));
const listed = (/** @type {Row} */ row) => list.red.find((each) => each.case === row.case && each.at.includes(row.at));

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
  const worse = red.filter((row) => !row.why.every((why) => listed(row)?.fails.includes(why)));
  const better = rows.filter((row) => row.passed && listed(row));
  const all = new Set(casesOf({}).map(titleOf));
  const stray = list.red.flatMap((each) => each.at.map((at) => titleOf({ name: each.case, at })))
    .filter((name) => !all.has(name));
  for (const row of worse) console.log(`Not a known fault: ${nameOf(row)}: ${row.why.join('; ')}`);
  for (const row of better) console.log(`Passes now, take it off the list: ${nameOf(row)}`);
  for (const name of stray) console.log(`On the list, but no such case: ${name}`);
  wrong = worse.length + better.length + stray.length;
  if (!wrong) console.log('Red exactly where the list says, and for the reasons it gives.');
}
process.exitCode = wrong || missing.length || !rows.length || run.signal || run.error ? 1 : 0;
