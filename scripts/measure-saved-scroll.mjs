// RESULT_ID: O1-AG-SAVED-SCROLL-MEASURE-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-saved-scroll.mjs              all rounds, the table and the verdicts
//   node scripts/measure-saved-scroll.mjs sum <log>    the table and the verdicts again, from a job's log
// "a picture and a link in a paragraph follow the same rule" found nothing where Edit paragraph should be. Is it the
// answer to the save that scrolls the page back to the chosen block, after the test has scrolled to the button?
// 1440 x 900 px, light, main and the train in turns in one Chrome, a server and a page of its own for each round.
//   A   scroll to the button, then the held answer to the save is let go
//   B   the answer first, then the scroll
//   P   as B, but the picture fails only after the scroll: the other thing that could move the button
//   L   as A, with a picture that loads
// In A the picture has loaded or failed before the answer is let go. A round whose save wasn't held, or wasn't
// answered, is VOID and is run again, eight times at most for each order. Red: some version has no answer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { freePort } from '../test-support/chrome-env.mjs';
import { startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { ARMS, judge, ORDERS, table, voidOf } from './measure-saved-scroll-read.mjs';
import { measure } from './measure-saved-scroll-round.mjs';

/** @type {Record<string, string>} */
const SHA = { main: 'eab3d39d0544cb72f383bea7e6660a887ad78757', train: 'e39dcf061fa180926198bcbc5499b752e47aa7bf' };
const TRIES = 8, STOP = 11 * 60000, begun = performance.now();

/** Each version's own dev server. @param {string} root */
async function starts(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', ...Object.values(SHA)], { stdio: 'inherit' });
  /** @type {Record<string, any>} */ const all = {};
  for (const arm of ARMS) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, SHA[arm]]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    all[arm] = (await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href)).startDevServer;
  }
  return all;
}

async function run() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const root = mkdtempSync(join(tmpdir(), 'measure-saved-scroll-'));
  /** @type {any[]} */ const rows = [];
  try {
    const all = await starts(root), port = await freePort(), pid = await startChrome(port);
    try {
      // Once each, not counted: the first page of a Chrome is slower.
      for (const arm of ARMS) {
        await measure(port, all[arm], { order: 'B' }).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
      }
      for (let round = 1; round <= TRIES; round++) {
        for (const [order, want] of Object.entries(ORDERS)) for (const arm of round % 2 ? ARMS : ARMS.toReversed()) {
          const counted = rows.filter((row) => row.arm === arm && row.order === order && !voidOf(row)).length;
          if (counted >= want || performance.now() - begun > STOP) continue;
          /** @type {any} */ let row = { arm, order, round };
          try { row = { ...row, ...await measure(port, all[arm], { order }) }; }
          catch (error) { row.failed = String(error.message).split('\n')[0]; }
          rows.push(row);
          console.log(`DATA ${JSON.stringify(row)}`);
        }
      }
    } finally { await stopOwnedChrome(port, pid); }
  } finally { rmSync(root, { recursive: true, force: true }); }
  return rows;
}

const rows = process.argv[2] !== 'sum' ? await run() : readFileSync(process.argv[3], 'utf8').split('\n')
  .map((line) => line.match(/DATA (\{.*\})\s*$/)?.[1]).filter((row) => row !== undefined).map((row) => JSON.parse(row));
console.log(`\nEach path is: after the scroll > with the picture done > at the press. scrollY starts before the scroll.
Times are from the test's scroll.\n${table(rows)}\n`);
const verdicts = ARMS.map((arm) => judge(rows, arm));
for (const { lines } of verdicts) console.log(lines.join('\n'));
console.log(`Took ${Math.round((performance.now() - begun) / 1000)} s.`);
if (!verdicts.every(({ measured }) => measured)) process.exitCode = 1;
