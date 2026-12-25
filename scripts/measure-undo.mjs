// RESULT_ID: O1-AG-UNDO-ON-TOP-SMOOTH-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-undo.mjs scroll 1       one share of four: how fast the page draws while it scrolls
//   node scripts/measure-undo.mjs sum <file>...  on any machine, no browser: all shares together, the verdict first. A
//                                                file is a job's log, or a job's notices as GitHub's API gives them
// Each round has a page of its own, 375 px wide, whose panel has grown as it grows for an author. The wheel then
// scrolls it up evenly while the panel gives back its room, on a CPU six times slower. 20 rounds an arm in a share, and
// 3 more with Chrome's trace, in an order in which each arm follows each other arm equally often:
//   without  main right before #1123                        again   the same once more: their difference is noise
//   merged   main with #1123, as it was merged              next    main with #1123 and #1125
//   slow     `merged` with #1123's own mend taken out, as #1101 was: known to be slow, so the fault can be seen
//
// WHY IT IS READ TWICE. Run 51705835708 was red the first time, 22.3 ms a frame with #1123 and 19.0 without, and green
// the second, 17.3 and 17.1. Every round there ended at scrollY 30, wherever it began, and with #1123 it had about 28
// per cent fewer frames in both. By its time and the wheel's pace it scrolled some 170 px, and 232 without. If it began
// nearer to the top, it lost cheap frames at its end, and its mean went up by that alone, the more the slower the
// machine. So each round is now read both ways from the same frames, and both are always printed:
//   EQUAL    the first DISTANCE px each arm scrolls from its own start. This one answers the question.
//   OLD WAY  to scrollY 30, by the code and the limits of the red run (measure-undo-read.mjs, not changed).
// THE LIMITS, those of run 51662225659 on a phone, the same for both and not changed: LIMITS in measure-undo-read.mjs.
// `base` is the middle of the two arms without #1123.
//   Red: an arm with #1123 has a median frame over 1 ms above base, over 0.3 per cent of its frames took more than 50
//     ms, `data-hang` changed at all, a round had over 1 big restyle, or the label jumped more often a round than in
//     either arm without #1123. `data-hang` and restyles are counted over the whole round in both readings.
//   Void: under 36 usable rounds in an arm, or none traced. The two arms without #1123 over 1 ms apart. The slow arm
//     less than 4 ms slower than base, or `data-hang` changed less than once a round there: nothing was tested.
// EQUAL HAS RULES BESIDES, set on 25 December at 03:15 and tightened at 03:22 after a reading: a share that was left
// out could take a slow `merged` out of sight with it, as it would have done with the only red share of run
// 51705835708. Both were written before any round was read this way.
//   1. A share where `without` and `again`, the same code, are over 1 ms apart can't answer a question of 1 ms. It is
//      left out of the times, and the verdict names it with its numbers. Two of the four shares must be left, or all is
//      void. But in no share, left out or not, may an arm with #1123 be over 1 ms above the slower of those two: then
//      the verdict is void at best.
//   2. A round that never scrolled DISTANCE px can't be used. Under 18 of 20 in an arm of a share: void.
//   3. The label moved over 5 px more or less than without #1123: the arms did not do the same work.
//   4. Under four shares read: void.
//   5. `data-hang`, big restyles and jumps are judged over all shares, also those left out, and are red whatever the
//      times say. Long frames are red if they are over the limit in all shares or in those that are left.
//   6. All rounds in one heap say one thing of the 1 ms, and the mean of the shares' own differences the other: the
//      machines are too unlike to be put together: void.
// VOID IS NEVER GREEN. It says that #1123 has not been shown to be as smooth, and it tells whatever was over a limit. A
// share judges nothing: its job is red when it measured too little.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALL as ARMS, bothOf, JOBS, order } from './measure-undo-equal.mjs';
import { PLAIN, tooFew, TRACED } from './measure-undo-read.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';

/** What each arm is a copy of: main right before #1123, #1123 as it was merged on it, and #1125 on that. To measure
 * another version, change its line here, and nothing else. GitHub must have it. */
export const BEFORE = '6fd61503de5f127862a844aaad9ce52089fc498b';
export const AFTER = '25172a52ff954b32fda93f91fa7b0b6edf92dfc7';
export const NEXT = 'c0f7a1bc228fee5a40795dc6f60e0f8cd869263e';
/** @type {Record<string, string>} */
const COPIES = { without: BEFORE, again: BEFORE, slow: AFTER, merged: AFTER, next: NEXT };
/** After STOP no round begins, and the cleaning up may take LAST, both in ms: the job has 15 minutes. */
const STOP = 11 * 60000, LAST = 60000, begun = performance.now();
const HANG = 'src/chrome/said-hang.js';
/** @typedef {[string, string, string]} Change a file, what stands there, and what is put there */
/** The arms with #1123, and what is changed in their copy. @type {Record<string, Change[]>} */
export const CHANGES = {
  merged: [],
  next: [],
  slow: [
    [HANG, `new win.MutationObserver((all) => {
    if (all.some(({ type, target, attributeName, oldValue }) => type !== 'attributes'
      || /** @type {Element} */ (target).getAttribute(attributeName ?? '') !== oldValue)) look();
  });`, 'new win.MutationObserver(look);'],
    [HANG, `'data-said', 'data-kind'] });`, `'data-said'] });`],
  ],
};

/** @param {string} code @param {Change} change */
export function change(code, [file, was, now]) {
  assert.equal(code.split(was).length, 2, `${file} has one place for: ${was.trim()}`);
  return code.replace(was, () => now);
}

/** @param {string} root */
async function servers(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', BEFORE, AFTER, NEXT], { stdio: 'inherit' });
  /** @type {Record<string, { url: string, close: () => Promise<any> }>} */ const all = {};
  for (const arm of ARMS) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, COPIES[arm]]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    for (const one of CHANGES[arm] ?? []) {
      writeFileSync(join(dir, one[0]), change(readFileSync(join(dir, one[0]), 'utf8'), one));
    }
    const { startDevServer } = await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href);
    all[arm] = await startDevServer(0);
  }
  return all;
}

/** @param {string} title @param {object} row */
const tell = (title, row) => {
  const line = `ROW ${JSON.stringify(row)}`;
  console.log(`::notice title=${title}::${line.replaceAll('%', '%25')}`);
  return line;
};

/** What goes wrong in the cleaning up is told and no more, and it is waited for no longer than LAST.
 * @param {() => Promise<void>} run */
async function cleanUp(run) {
  /** @type {NodeJS.Timeout | undefined} */ let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done('it took too long'), LAST); });
  const why = await Promise.race([run().catch((error) => String(error?.message ?? error)), late]);
  clearTimeout(timer);
  if (why) console.log(`CLEANING UP ENDED: ${String(why).split('\n')[0]}`);
}

/** @param {number} share */
async function main(share) {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const { startChrome, stopOwnedChrome } = await import('./lib/chrome.mjs');
  const { freePort } = await import('../test-support/chrome-env.mjs');
  const { scrollRound, tracing } = await import('./measure-undo-round.mjs');
  const root = mkdtempSync(join(tmpdir(), 'measure-undo-'));
  const all = await servers(root), port = await freePort(), pid = await startChrome(port);
  /** @type {any[]} */ const rounds = [];
  /** @type {Awaited<ReturnType<typeof tracing>> | undefined} */ let trace;
  /** @type {ReturnType<typeof bothOf>[]} */ let rows;
  try {
    const open = trace = await tracing(port);
    const run = (/** @type {string} */ arm, /** @type {boolean} */ traced) =>
      scrollRound(port, all[arm].url, arm in CHANGES, traced ? open : null);
    // Once each, not counted: the first page of a Chrome is slower.
    for (const arm of ARMS) await run(arm, false).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
    for (let round = 0; round < PLAIN + TRACED; round++) for (const arm of order(round + share)) {
      const traced = round >= PLAIN;
      let got;
      // A round that fails is told, and counts as one that can't be used.
      if (performance.now() - begun > STOP) got = { failed: 'no time left' };
      else try { got = await run(arm, traced); } catch (error) {
        got = { failed: String(error.message).split('\n')[0] };
      }
      rounds.push({ arm, traced, ...got });
      console.log(`ROUND ${JSON.stringify(rounds.at(-1))}`);
    }
    rows = ARMS.map((arm) => bothOf(share, arm, rounds));
  } finally {
    await cleanUp(async () => {
      trace?.close();
      await stopOwnedChrome(port, pid);
      for (const { close } of Object.values(all)) await close();
      rmSync(root, { recursive: true, force: true });
    });
  }
  for (const why of new Set(rounds.map(({ failed }) => failed).filter(Boolean))) console.log(`FAILED: ${why}`);
  console.log(rows.map((row) => tell(`${row.arm} ${share}`, row)).join('\n'));
  assert.deepEqual([tooFew(rows.map(({ old }) => old)), tooFew(rows.map(({ equal }) => equal))], [[], []],
    'these have too few usable rounds, the old way and over an equal distance');
}

if (process.argv[1]?.endsWith('measure-undo.mjs')) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'sum') console.log(summary(rowsIn(rest.map((file) => readFileSync(file, 'utf8')))));
  else {
    assert.match(process.argv.slice(2).join(' '), new RegExp(`^scroll [1-${JOBS}]$`), 'see the top of this file');
    await main(Number(rest[0]));
    process.exit(); // a cleaning up that hung may still hold on
  }
}
