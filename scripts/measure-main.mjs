// A measurement, never merged. How main scrolls on a narrow window, against main right before #1123.
//   node scripts/measure-main.mjs scroll 1       one job of four, on GitHub's CI only
//   gh run view <run> --log | node scripts/measure-main.mjs sum       on any machine, no browser: the answer
// Each round has a page of its own, 375 px wide, on a CPU six times slower. The wheel turns evenly, and every side is
// read over the same distance from its own start:
//   panel, up         the start page with a link chosen: its panel has grown, and gives back its room. 140 px.
//   long page, down   some 1,540 words, nothing chosen, from the top. 1000 px. Then `long page, up`, 900 px.
// The sides take turns, and their order changes from turn to turn through all six orders:
//   before   main right before #1123          again   the same once more: their difference is noise
//   main     main as it is to be shown
//
// THE RULES, set before any round of this was read, for each case by itself, over all four jobs:
//   No answer: a side has under 2400 frames, or under 90 per cent of its rounds came as far as they should. At 2400
//     frames 0.3 per cent is 7 of them. Nor if `before` and `again` are over 1 ms a frame apart, or their stalls are
//     further apart than below, or a job is missing. A stall is a frame that took over 50 ms.
//   Slower: main takes over 1 ms a frame more than `before` and `again`, compared turn by turn, by the median or by the
//     mean of the turns. Or it has over 0.3 points more stalls than the worse of the two, and more than twice what
//     chance gives for so many stalls (their number's square root).
//   The median, the 95th and the longest frame are told and judge nothing: they go in steps of a whole frame.
//   Told besides: whether main's own stalls are over 0.3 per cent, whatever `before` has.
// A job is red when it measured less than its fourth. A green job says only that enough was measured. `sum` ends with 1
// unless main is not slower in every case.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { longArticle } from '../test-support/long-article.mjs';
import { CASES, JOBS, order, roundsIn, SIDES, summary, table, tooLittle } from './measure-main-read.mjs';

const BEFORE = '6fd61503de5f127862a844aaad9ce52089fc498b', MAIN = 'db7fc94a1f80fb35f2a87ce1346474226b9bd4d6';
/** @type {Record<string, string>} */
const COPIES = { before: BEFORE, again: BEFORE, main: MAIN };
const PANEL = ['panel, up'], LONG = ['long page, down', 'long page, up'];
/** What is scrolled in a turn, each by all sides before the next: the panel's page twice as often. */
export const TURN = [PANEL, LONG, PANEL];
export const TURNS = 12;
/** Every turn of a job, and the order of its sides. Each page goes through the six orders by itself, equally often.
 * @param {number} job */
export function plan(job) {
  /** @type {Map<string[], number>} */ const had = new Map();
  return Array.from({ length: TURNS * TURN.length }, (_, i) => {
    const cases = TURN[i % TURN.length], n = had.get(cases) ?? 0;
    had.set(cases, n + 1);
    return { i, cases, sides: order(n + job) };
  });
}
/** After STOP no round begins, in ms: the job has 15 minutes. */
const STOP = 12.5 * 60000, begun = performance.now();

/** Two servers for each side, from a copy of its commit: the start page and the long one. @param {string} root */
async function servers(root) {
  execFileSync('git', ['fetch', '--quiet', '--depth', '1', 'origin', BEFORE, MAIN], { stdio: 'inherit' });
  /** @type {Record<string, { url: string, close: () => Promise<any> }[]>} */ const all = {};
  for (const side of SIDES) {
    const dir = join(root, side), tar = `${dir}.tar`;
    mkdirSync(dir);
    execFileSync('git', ['archive', '--format=tar', '-o', tar, COPIES[side]]);
    execFileSync('tar', ['-xf', tar, '-C', dir]);
    symlinkSync(resolve('node_modules'), join(dir, 'node_modules'));
    const { startDevServer } = await import(pathToFileURL(join(dir, 'scripts/dev.mjs')).href);
    all[side] = [await startDevServer(0),
      await startDevServer(0, undefined, undefined, undefined, () => longArticle())];
  }
  return all;
}

/** @param {number} job */
async function main(job) {
  assert.ok(process.env.GITHUB_ACTIONS, 'this runs on GitHub only');
  const { freePort, startChrome, stopOwnedChrome } = await import('./lib/chrome.mjs');
  const { round } = await import('./measure-main-round.mjs');
  const root = mkdtempSync(join(tmpdir(), 'measure-main-'));
  const all = await servers(root), port = await freePort(), pid = await startChrome(port);
  /** @type {import('./measure-main-read.mjs').Round[]} */ const rounds = [];
  const run = (/** @type {string} */ side, /** @type {string[]} */ cases) =>
    round(port, all[side][cases === LONG ? 1 : 0].url, cases);
  try {
    // Once each, not counted: the first page of a Chrome is slower.
    for (const side of SIDES) for (const cases of [PANEL, LONG]) {
      await run(side, cases).catch((error) => console.log(`WARM ${side}: ${error.message}`));
    }
    for (const { i, cases, sides } of plan(job)) for (const side of sides) {
      let got;
      // A round that fails is told, and counts as one that can't be used.
      try {
        assert.ok(performance.now() - begun < STOP, 'no time left');
        got = await run(side, cases);
      } catch (error) { got = cases.map((what) => ({ what, failed: String(error.message).split('\n')[0] })); }
      for (const one of got) {
        rounds.push({ job, turn: i, side, ...one });
        console.log(`ROUND ${JSON.stringify(rounds.at(-1))}`);
      }
    }
  } finally {
    await stopOwnedChrome(port, pid).catch((error) => console.log(`CLEANING UP: ${error.message}`));
  }
  console.log([`Job ${job} of ${JOBS}. The answer comes from all of them together (sum).`,
    ...table(rounds)].join('\n'));
  rmSync(root, { recursive: true, force: true });
  assert.deepEqual(Object.keys(CASES).flatMap((what) => tooLittle(rounds, what, 1).map((why) => `${what}: ${why}`)), [],
    'too little was measured');
}

if (process.argv[1]?.endsWith('measure-main.mjs')) {
  const said = process.argv.slice(2).join(' ');
  if (said === 'sum') {
    const { good, text } = summary(roundsIn(readFileSync(0, 'utf8')));
    console.log(text);
    process.exitCode = good ? 0 : 1;
  } else {
    assert.match(said, new RegExp(`^scroll [1-${JOBS}]$`), 'see the top of this file');
    // The servers are left to the end of the process, also when it fails.
    await main(Number(said.slice(-1))).then(() => process.exit(0), (error) => {
      console.error(error);
      process.exit(1);
    });
  }
}
