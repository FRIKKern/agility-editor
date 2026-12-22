// Does writing and pasting several paragraphs on the page feel like one text? Runs every case in a real Chrome and
// says, case by case, whether it does. One line of JSON for each case is kept in one-text/lines.jsonl under
// AGILITY_EVIDENCE_DIR (one-text-other/lines.jsonl with --cases), or in a folder that is printed.
//   node scripts/one-text.mjs                 red when any case is red
//   node scripts/one-text.mjs --known         red when a case is red that test-support/one-text-today.json does not
//                                             list, or fails in another way than it says there
//   node scripts/one-text.mjs --cases <file>  the pasting cases of another file, as test-support/one-text-cases.json
//   node scripts/one-text.mjs --only <name>   only the cases whose name fits this pattern, such as "^T9|^L6, middle"
// Lost and moved are words for the pasted texts (L), and letters for the keys (T): joining paragraphs joins words.
// A case that counts:false in its file is printed for information and never decides anything.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { groupsOf, titleOf } from '../test-support/one-text-all.mjs';
import { gatesOf } from '../test-support/one-text-gates.mjs';

const { values: { known, cases: file, only } } = parseArgs({ options: { known: { type: 'boolean' },
  cases: { type: 'string' }, only: { type: 'string' } } });
const env = { ...process.env, ONE_TEXT_CASES: file && resolve(file), ONE_TEXT_ONLY: only };
const kept = process.env.AGILITY_EVIDENCE_DIR;
const out = kept ? resolve(kept, file ? 'one-text-other' : 'one-text') : mkdtempSync(join(tmpdir(), 'one-text-'));
const lines = join(out, 'lines.jsonl');
mkdirSync(out, { recursive: true });
rmSync(lines, { force: true });

const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'scripts/one-text-run.mjs'], {
  stdio: 'inherit', env: { ...env, ONE_TEXT_OUT: out } });

/** @type {import('../test-support/one-text-case.mjs').Row[]} */
const rows = existsSync(lines) ? readFileSync(lines, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
const planned = groupsOf(env).flatMap(([, cases]) => cases.map(titleOf));
const nameOf = (/** @type {{ case: string, place: string }} */ row) => `${row.case}, ${row.place}`;
const missing = planned.filter((name) => rows.filter((row) => nameOf(row) === name).length !== 1);
const counted = rows.filter((row) => row.counts !== false), red = counted.filter((row) => !row.passed);
/** @type {{ case: string, place: string, fails: string[], why: string }[]} */
const list = known && !file ? JSON.parse(readFileSync('test-support/one-text-today.json', 'utf8')).red
  .filter((/** @type {{ case: string, place: string }} */ each) => new RegExp(only || '').test(nameOf(each))) : [];

console.log(`\n${'case'.padEnd(34)}result  lost moved keys  more`);
for (const row of rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en', { numeric: true }))) {
  const { lost = '', moved = '', keys = '', px, letters, slowest } = row;
  const more = [row.counts === false && 'for information', letters !== undefined && `${px} px, ${letters} letters`,
    slowest?.ms >= 1000 && `${slowest.key} held the page for ${slowest.ms} ms`,
    ...row.why].filter(Boolean).join('; ');
  console.log(nameOf(row).padEnd(34) + (row.passed ? 'pass' : 'RED').padEnd(8) + String(lost).padEnd(5)
    + String(moved).padEnd(6) + String(keys).padEnd(6) + more);
}
const sum = (/** @type {'lost' | 'moved'} */ key) => counted.filter((row) => !row.case.startsWith('T'))
  .reduce((all, row) => all + (row[key] ?? 0), 0);
console.log(`\n${counted.length - red.length} of ${counted.length} pass. Pasted words lost ${sum('lost')}, `
  + `moved ${sum('moved')}. Lines: ${lines}`);
if (!only) for (const line of gatesOf(rows, !!file)) console.log(line);
for (const name of missing) console.log(`No single result for ${name}`);

const listed = (/** @type {{ case: string, place: string }} */ row) =>
  list.find((each) => nameOf(each) === nameOf(row));
const worse = red.filter((row) => !row.why.every((why) => listed(row)?.fails.includes(why)));
const better = list.filter((each) => counted.some((row) => nameOf(row) === nameOf(each) && row.passed));
const stray = list.filter((each) => !rows.some((row) => nameOf(row) === nameOf(each)));
if (known && !file) {
  for (const row of worse) console.log(`Not in the list of what is red today: ${nameOf(row)}: ${row.why.join('; ')}`);
  for (const each of better) console.log(`Red in the list, passes now: ${nameOf(each)}`);
  for (const each of stray) console.log(`In the list, but no such case: ${nameOf(each)}`);
  if (!worse.length && !better.length) console.log('Red exactly where the list says, and for the reasons it gives.');
}
const failed = known && !file ? worse.length + stray.length : red.length;
process.exitCode = failed || missing.length || !rows.length || (run.signal || run.error) ? 1 : 0;
