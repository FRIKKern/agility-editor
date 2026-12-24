// RESULT_ID: O1-AG-UNDO-ON-TOP-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-scroll.mjs 1/5             runs its share of the rounds
//   node scripts/measure-scroll.mjs sum <log>...    all shares together, from their logs, and what the limits say
// Why the page draws more slowly with #1101 while it scrolls, on a slowed CPU. 375 x 790 px, one Chrome and one page at
// a time, no press while it measures. In each round the panel has grown first, as it grows for an author
// (test-support/press-grow.mjs), and the wheel then scrolls the page evenly, 3 px each 16 ms, in two passes:
// `scrolled`: up from where the panel grew, till 30 px from the top. The panel gives back its room meanwhile.
// `leaving`: down from the page's top, till 250 ms after it has left it. The panel is at its cap by then.
// Five arms, 40 rounds each, in an order that turns by one each round:
//   without      e050ce68, the commit before #1101
//   again        the same once more: what differs between these two is noise
//   with         a38df38c, #1101
//   no-listener  #1101 without top-row.js's scroll listener. What it does goes too: the row isn't fitted, and the
//                root's data-under and data-away don't change, as the page scrolls
//   no-sticky    #1101 with a header that scrolls away, and without its border's transition
// Then 10 rounds of each arm with Chrome's trace on, for paint, forced layouts and restyled elements. A trace costs
// time, more where more is forced, so those rounds give no frame times.
// The limits are in measure-scroll-read.mjs (LIMITS). One share has 8 of an arm's 40 rounds: it prints its table, and
// judges nothing. It is red only when it measured too little.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { freePort } from '../test-support/chrome-env.mjs';
import { startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { ARMS, askers, judge, LIMITS, PASSES, table } from './measure-scroll-read.mjs';
import { HEIGHT, measure, SLOW, tracing, WIDTH } from './measure-scroll-round.mjs';

const BEFORE = 'e050ce68fddd9a2cff68876cbf55a112d375e42c', AFTER = 'a38df38cbeb5a61b605db78264bac4482bd02ab7';
const STOP = 11 * 60000, begun = performance.now();
/** In one share, of five. */
const PLAIN = LIMITS.rounds / 5, TRACED = 2;
const ROW = 'src/chrome/top-row.js', HEADER = 'src/chrome/standalone-header.js';
/** What an arm's copy has changed. @type {Record<string, [string, string, string][]>} */
export const CHANGES = {
  'no-listener': [[ROW, `  win.addEventListener('scroll', () => { note(); fit(); }, { passive: true });\n`, '']],
  'no-sticky': [
    [HEADER, `(header.style, { position: 'sticky',`, `(header.style, { position: 'relative',`],
    [HEADER, `background: 'inherit', transition: 'border-color 120ms ease-out' });`, `background: 'inherit' });`],
    [ROW, 'header.style.top = out === undefined ? \'auto\' : `${0 - out}px`;', `header.style.top = 'auto';`],
  ],
};

/** @param {string} code @param {string} was @param {string} now */
export function change(code, was, now) {
  assert.equal(code.split(was).length, 2, `there is one place for: ${was.trim()}`);
  return code.replace(was, () => now);
}

/** @param {string} root @returns {Promise<Record<string, { url: string, close: () => Promise<any> }>>} */
export async function servers(root, arms = ARMS, changes = CHANGES) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', BEFORE, AFTER], { stdio: 'inherit' });
  /** @type {Record<string, any>} */ const all = {};
  for (const arm of arms) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, arm === 'without' || arm === 'again' ? BEFORE : AFTER]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    for (const [name, was, now] of changes[arm] ?? []) {
      writeFileSync(join(dir, name), change(readFileSync(join(dir, name), 'utf8'), was, now));
    }
    const { startDevServer } = await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href);
    all[arm] = await startDevServer(0);
  }
  return all;
}

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const [part] = (process.argv[2] ?? '1/5').split('/').map(Number);
  const root = mkdtempSync(join(tmpdir(), 'measure-scroll-')), all = await servers(root);
  const port = await freePort(), pid = await startChrome(port);
  /** @type {any[]} */ const rounds = [];
  /** @type {Awaited<ReturnType<typeof tracing>> | undefined} */ let trace;
  try {
    trace = await tracing(port);
    // Once each, not counted: the first page of a Chrome is slower.
    for (const arm of ARMS) {
      await measure(port, all[arm].url, null).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
    }
    for (let round = 1; round <= PLAIN + TRACED; round++) {
      const first = (round + part) % ARMS.length, traced = round > PLAIN;
      for (const arm of [...ARMS.slice(first), ...ARMS.slice(0, first)]) {
        /** @type {any} */ let row = { part, round, arm, traced };
        if (performance.now() - begun > STOP) row.failed = 'not run: no time left';
        else {
          try { row = { ...row, ...await measure(port, all[arm].url, traced ? trace : null) }; }
          catch (error) { row.failed = String(error.message).split('\n')[0]; }
        }
        rounds.push(row);
        console.log(`DATA ${JSON.stringify(row)}`);
      }
    }
    report(rounds, `Share ${part} of 5, ${WIDTH} x ${HEIGHT} px, CPU ${SLOW} times slower. No verdict: ${PLAIN} of `
      + `${LIMITS.rounds} rounds.`);
  } finally {
    trace?.close();
    await stopOwnedChrome(port, pid);
    for (const { close } of Object.values(all)) await close();
    rmSync(root, { recursive: true, force: true });
  }
  const short = ARMS.filter((arm) => PASSES.some((pass) =>
    rounds.filter((one) => one.arm === arm && !one.traced && one[pass]?.usable).length < PLAIN - 1
    || !rounds.some((one) => one.arm === arm && one.traced && one[pass]?.usable)));
  assert.deepEqual(short, [], 'these arms have too few usable rounds');
}

/** @param {any[]} rounds @param {string} title */
function report(rounds, title) {
  for (const pass of PASSES) for (const arm of ARMS) {
    for (const who of askers(rounds, pass, arm)) console.log(`FORCED ${pass}, ${arm}: ${who}`);
  }
  const failed = rounds.filter((one) => one.failed);
  for (const { arm, round, failed: why } of failed) console.log(`FAILED ${arm}, round ${round}: ${why}`);
  console.log(`\n${title}\nTimes in ms for each frame, medians over the rounds (plain + traced). Label: a round.`);
  console.log(table(rounds));
}

if (process.argv[1]?.endsWith('measure-scroll.mjs')) {
  if (process.argv[2] !== 'sum') await main();
  else {
    const rounds = process.argv.slice(3).flatMap((file) => readFileSync(file, 'utf8').split('\n')
      .map((line) => line.match(/DATA (\{.*\})\s*$/)?.[1]).filter((row) => row !== undefined)
      .map((row) => JSON.parse(row)));
    report(rounds, 'All shares together.');
    for (const pass of PASSES) console.log(`${pass}: ${judge(rounds.filter((one) => !one.traced), pass).says}`);
  }
}
