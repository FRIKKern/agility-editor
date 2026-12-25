// RESULT_ID: O1-AG-UNDO-ON-TOP-FINAL-MEASURE-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/measure-undo.mjs scroll 1       one share of two: how fast the page draws while it scrolls
//   node scripts/measure-undo.mjs sum <file>...  on any machine, no browser: both shares together, the verdict first. A
//                                                file is a job's log, or a job's notices as GitHub's API gives them
// Each round has a page of its own, 375 px wide, whose panel has grown as it grows for an author. The wheel then
// scrolls it up evenly while the panel gives back its room, on a CPU six times slower. Four arms, 20 rounds each in a
// share and 3 more with Chrome's trace, in an order that turns:
//   without  main right before #1123                        again   the same once more: their difference is noise
//   merged   main with #1123, as it was merged              slow    the same with #1123's own mend taken out, as #1101
//                                                                   was: known to be slow, so the fault can be seen
// Every share prints one short line for each arm, as a notice too, and those are all that `sum` reads. A share judges
// nothing: it is red when it measured too little.
// THE LIMITS, those of run 51662225659 on a phone, set before that run and not changed; the numbers are in
// measure-undo-read.mjs (LIMITS). `base` is the middle of the two arms without #1123.
//   Void: under 36 usable rounds of 40 in an arm, or none traced. The two arms without #1123 over 1 ms apart. The slow
//     arm less than 4 ms slower than base, or `data-hang` changed less than once a round there: nothing was tested.
//   Red: the merged arm's median frame over 1 ms above base, over 0.3 per cent of its frames took more than 50 ms,
//     `data-hang` changed at all, a round had over 1 big restyle, or the label jumped more often a round than in either
//     arm without #1123.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ARMS, PLAIN, rowOf, tooFew, TRACED } from './measure-undo-read.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';

/** Main right before #1123, and #1123 as it was merged on it. */
export const BEFORE = '6fd61503de5f127862a844aaad9ce52089fc498b', AFTER = '25172a52ff954b32fda93f91fa7b0b6edf92dfc7';
/** After STOP no round begins, and the cleaning up may take LAST, both in ms: the job has 15 minutes. */
const STOP = 11 * 60000, LAST = 60000, begun = performance.now();
const HANG = 'src/chrome/said-hang.js';
/** @typedef {[string, string, string]} Change a file, what stands there, and what is put there */
/** What an arm's copy of AFTER has changed. @type {Record<string, Change[]>} */
export const CHANGES = {
  merged: [],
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
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', BEFORE, AFTER], { stdio: 'inherit' });
  /** @type {Record<string, { url: string, close: () => Promise<any> }>} */ const all = {};
  for (const arm of ARMS) {
    const dir = join(root, arm), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, arm in CHANGES ? AFTER : BEFORE]);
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

const turned = (/** @type {number} */ by) => [...ARMS.slice(by % ARMS.length), ...ARMS.slice(0, by % ARMS.length)];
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
  /** @type {ReturnType<typeof rowOf>[]} */ let rows;
  try {
    const open = trace = await tracing(port);
    const run = (/** @type {string} */ arm, /** @type {boolean} */ traced) =>
      scrollRound(port, all[arm].url, arm in CHANGES, traced ? open : null);
    // Once each, not counted: the first page of a Chrome is slower.
    for (const arm of ARMS) await run(arm, false).catch((error) => console.log(`WARM ${arm}: ${error.message}`));
    for (let round = 0; round < PLAIN + TRACED; round++) for (const arm of turned(round + share)) {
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
    rows = ARMS.map((arm) => rowOf(share, arm, rounds));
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
  assert.deepEqual(tooFew(rows), [], 'these have too few usable rounds');
}

if (process.argv[1]?.endsWith('measure-undo.mjs')) {
  const [what, ...rest] = process.argv.slice(2);
  if (what === 'sum') console.log(summary(rowsIn(rest.map((file) => readFileSync(file, 'utf8')))));
  else {
    assert.match(process.argv.slice(2).join(' '), /^scroll [12]$/, 'see the top of this file');
    await main(Number(rest[0]));
    process.exit(); // a cleaning up that hung may still hold on
  }
}
