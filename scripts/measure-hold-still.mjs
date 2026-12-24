// RESULT_ID: O1-AG-HOLD-STILL-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-hold-still.mjs 1/5             runs its share of the rounds
//   node scripts/measure-hold-still.mjs sum <log>...    all shares together, from their logs, and what LIMITS says
// The form that stands still under a press, against the same page without it, taking turns in one Chrome, one page at
// a time. 375 x 790 px, with a mouse and a wheel: a finger is not measured. In each round a link is chosen and its form
// is open. The page then glides up, more and more slowly, and what is pressed is aimed at while it glides.
//   label, href   one press in the field, some 90 ms after the aim, and five letters
//   double        two presses at one spot in the label, and five letters
//   Apply         a press where Apply stands right then. The script brings it clear of the row at the form's foot first
// `grown`: the form has taken room and gives it back as the page glides. `capped`: it never had it.
// Before each round the server's page is set back to its first one, and that is checked.
// The limits, set on 24 December 2026 before this had run once (LIMITS in measure-hold-still-read.mjs holds
// them). Each set is 30 rounds, 6 in each of five shares, at the CPU's own pace or slowed four times. The two paces
// are counted together, so each kind has 60 rounds without the mend and 60 with it.
//   The run counts     five different shares, 30 different rounds in each set, 24 of them usable; a form that never
//                      grew loses at most 2 of 60, in each version
//   The fault is shown without the mend: label, href and double each lose 15 of 60 or more, and Apply moves under the
//                      press in 15 of 60 or more. Otherwise that kind is `not shown`, and never `works`. About half
//                      the presses are expected to come after the form has stopped, so some 28 of 60 lost
//   The mend works     label, href, double and Apply's click each lost at most 4 of 60; no letters in the wrong place;
//                      Apply never moves under the press
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { freePort } from '../test-support/chrome-env.mjs';
import { startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { judge, LIMITS, SETS, table } from './measure-hold-still-read.mjs';
import { measure } from './measure-hold-still-round.mjs';

const SHA = { without: '7a58ddd033a82ccae1c3115b2b85ab4b9aeb95c6', with: 'f6b21dc90c7aa921321565503ff30a17fe32158a' };
const SHARES = 5, STOP = 11 * 60000, begun = performance.now();

/** @param {string} root @returns {Promise<Record<string, { url: string, close: () => Promise<any> }>>} */
async function servers(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  /** @type {Record<string, any>} */ const all = {};
  for (const [arm, sha] of Object.entries(SHA)) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, sha]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    const { startDevServer } = await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href);
    all[arm] = await startDevServer(0);
  }
  return all;
}

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const [part] = (process.argv[2] ?? `1/${SHARES}`).split('/').map(Number);
  const root = mkdtempSync(join(tmpdir(), 'measure-hold-still-')), all = await servers(root);
  const port = await freePort(), pid = await startChrome(port);
  /** @type {any[]} */ const rows = [];
  try {
    // Once each, not counted: the first page of a Chrome is slower.
    for (const arm of Object.keys(SHA)) {
      await measure(port, all[arm].url, SETS[0]).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
    }
    for (let round = 1; round <= LIMITS.rounds / SHARES; round++) {
      // The two versions of a set run one right after the other, and take turns at being first.
      const first = (round * 6 + part * 2) % SETS.length, order = [...SETS.slice(first), ...SETS.slice(0, first)];
      if ((round + part) % 2) for (let n = 0; n < order.length; n += 2) order.splice(n, 2, order[n + 1], order[n]);
      for (const set of order) {
        /** @type {any} */ let row = { part, round, ...set };
        if (performance.now() - begun > STOP) row.failed = 'not run: no time left';
        else {
          try { row = { ...row, ...await measure(port, all[set.arm].url, set) }; }
          catch (error) { row.failed = String(error.message).split('\n')[0]; }
        }
        rows.push(row);
        console.log(`DATA ${JSON.stringify(row)}`);
      }
    }
  } finally {
    await stopOwnedChrome(port, pid);
    for (const { close } of Object.values(all)) await close();
    rmSync(root, { recursive: true, force: true });
  }
  console.log(`\nShare ${part} of ${SHARES}. No verdict: ${LIMITS.rounds / SHARES} of ${LIMITS.rounds} rounds.`);
  console.log(table(rows));
  console.log(`Took ${Math.round((performance.now() - begun) / 1000)} s.`);
}

if (process.argv[2] !== 'sum') await main();
else {
  const rows = process.argv.slice(3).flatMap((file) => readFileSync(file, 'utf8').split('\n')
    .map((line) => line.match(/DATA (\{.*\})\s*$/)?.[1]).filter((row) => row !== undefined)
    .map((row) => JSON.parse(row)));
  console.log(table(rows));
  for (const line of judge(rows)) console.log(line);
}
