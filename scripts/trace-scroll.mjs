// RESULT_ID: O1-AG-UNDO-ON-TOP-01. A measurement, never merged. It runs on GitHub's CI only, over copies.
//   node scripts/trace-scroll.mjs
// What makes some 250 elements need a new style, 15 times a round, while the page scrolls with #1101 (run 51652933494),
// and what starts top-row.js's `fit`, where that is paid. The page, the panel and the wheel are measure-scroll.mjs's,
// in its first pass only. Every round is traced, so its times are to be compared with each other alone.
// Eight arms, 4 rounds each, in an order that turns by two each round:
//   without        e050ce68, the commit before #1101
//   with           a38df38c, #1101, as all that follow
//   no-watch       without top-row.js's three watchers: of the bar, of the messages, of sizes
//   no-bar-watch, no-said-watch, no-size-watch   without that one
//   no-fit         without the three and without the scroll listener: nothing starts `fit` while the page scrolls
//   over-once      --over is written on the root only when it is another value
// Each copy but the first tells what started `fit` (test-support/scroll-why.mjs). Its lines keep their numbers.
// The result is in the job's summary, and as notices on the job. The limits are in trace-scroll-read.mjs (LIMITS).
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from '../test-support/chrome-env.mjs';
import { startChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { measure, tracing } from './measure-scroll-round.mjs';
import { servers } from './measure-scroll.mjs';
import { ARMS, LIMITS, readWhy, tell, verdict } from './trace-scroll-read.mjs';

const STOP = 9 * 60000, begun = performance.now(), ROW = 'src/chrome/top-row.js';
/** @typedef {[string, string, string]} Change */
/** @type {Change} */ const TAG = [ROW, '  const fit = () => {\n    settle();',
  '  const fit = (...told) => /** @type {any} */ (win).tellFit(told, fitting), fitting = () => {\n    settle();'];
const OFF = '({ observe: () => {} })';
/** @type {Change} */ const BAR = [ROW, 'new win.MutationObserver(fit).observe(bar,', `${OFF}.observe(bar,`];
/** @type {Change} */ const SAID = [ROW, 'new win.MutationObserver(fit).observe(said,', `${OFF}.observe(said,`];
/** @type {Change} */ const SIZE = [ROW, 'new win.ResizeObserver(fit)', OFF];
/** @type {Change} */ const SCROLL = [ROW,
  `win.addEventListener('scroll', () => { note(); fit(); }, { passive: true });`, ''];
const OVER = "root.style.setProperty('--over', `${over}px`);";
/** What an arm's copy has changed. @type {Record<string, Change[]>} */
export const CHANGES = {
  with: [TAG],
  'no-watch': [TAG, BAR, SAID, SIZE],
  'no-bar-watch': [TAG, BAR],
  'no-said-watch': [TAG, SAID],
  'no-size-watch': [TAG, SIZE],
  'no-fit': [TAG, BAR, SAID, SIZE, SCROLL],
  'over-once': [TAG, [ROW, OVER, "if (root.style.getPropertyValue('--over') !== `${over}px`) " + OVER]],
};

/** GitHub keeps 10 notices of a step, and 4096 characters of each. @param {string} title @param {string} text */
export const notice = (title, text) => `::notice title=${title}::${text.slice(0, 4000).replaceAll('%', '%25')
  .replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;

async function main() {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const root = mkdtempSync(join(tmpdir(), 'trace-scroll-')), all = await servers(root, ARMS, CHANGES);
  const port = await freePort(), pid = await startChrome(port), how = { passes: ['scrolled'], read: readWhy };
  /** @type {any[]} */ const rounds = [];
  /** @type {string[]} */ const failed = [];
  /** @type {Awaited<ReturnType<typeof tracing>> | undefined} */ let trace;
  try {
    trace = await tracing(port);
    // Once each, not counted: the first page of a Chrome is slower.
    for (const arm of ARMS) {
      await measure(port, all[arm].url, null, how).catch((error) => failed.push(`${arm}, warming: ${error.message}`));
    }
    for (let round = 1; round <= LIMITS.rounds; round++) {
      const first = (round * 2) % ARMS.length;
      for (const arm of [...ARMS.slice(first), ...ARMS.slice(0, first)]) {
        if (performance.now() - begun > STOP) { failed.push(`${arm}, round ${round}: no time left`); continue; }
        try { rounds.push({ arm, round, ...await measure(port, all[arm].url, trace, how) }); }
        catch (error) { failed.push(`${arm}, round ${round}: ${String(error.message).split('\n')[0]}`); }
      }
    }
  } finally {
    trace?.close();
    await stopOwnedChrome(port, pid);
    for (const { close } of Object.values(all)) await close();
    rmSync(root, { recursive: true, force: true });
  }
  const { red, text } = verdict(rounds);
  const parts = [['Verdict', [text, ...failed.slice(0, 8).map((one) => `FAILED ${one}`)].join('\n')],
    ...ARMS.map((arm) => [arm, tell(rounds, arm)])];
  const whole = parts.map(([, one]) => one).join('\n\n');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `~~~text\n${whole.replaceAll('~~~', '- -')}\n~~~\n`);
  }
  console.log(whole);
  for (const [title, one] of parts) console.log(notice(title, one));
  assert.deepEqual(red, [], 'this run does not answer');
}

if (process.argv[1]?.endsWith('trace-scroll.mjs')) await main();
