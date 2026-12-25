// For a measurement, never merged. What measure-main.mjs says at its limits, and that a draft gets
// its jobs. No browser.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { RECORD } from '../test-support/press-recorder.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { CASES, gapsOf, JOBS, judge, roundsIn, SIDES, summary, tooLittle } from './measure-main-read.mjs';
import { LOOP, PASS, READY } from './measure-main-round.mjs';
import { plan } from './measure-main.mjs';

const WHAT = Object.keys(CASES), [PANEL] = WHAT, EACH = 40;
/** As many frames of `ms` as a round has, and `long` of them at 60 ms. */
const frames = (ms = 17, long = 0, many = EACH) => Array.from({ length: many }, (_, i) => (i < long ? 60 : ms));
/** All rounds of all jobs. @param {(side: string, nth: number, job: number) => number[] | undefined} [gaps] */
const rounds = (gaps = () => frames()) => Array.from({ length: JOBS }, (_, j) => j + 1).flatMap((job) =>
  WHAT.flatMap((what) => Array.from({ length: CASES[what].rounds }, (_, turn) => SIDES.map((side) =>
    ({ job, turn, side, what, gaps: gaps(side, turn, job) }))).flat()))
  .map((one) => (one.what === PANEL || !one.gaps ? one : { ...one, gaps: [...one.gaps, ...one.gaps] }));
const main = (/** @type {(nth: number) => number[] | undefined} */ gaps) =>
  judge(rounds((side, nth) => (side === 'main' ? gaps(nth) : frames())), PANEL);

test('a round is read from its last still frame to the first that has come so far, in both directions', () => {
  const rows = [[0, 100], [16, 100], [32, 97], [49, 94], [120, 90], [136, 80]];
  assert.deepEqual(gapsOf(rows, -10), [16, 17, 71]);
  assert.deepEqual(gapsOf(rows.map(([at, y]) => [at, -y]), 10), [16, 17, 71]);
  assert.deepEqual([gapsOf(rows, -21), gapsOf(rows, 5), gapsOf(rows.slice(0, 2), -10), gapsOf([], 1)],
    [null, null, null, null]);
});

test('slower: over 1 ms a frame, in the median or in the mean, or over 0.3 points more stalls', () => {
  assert.equal(main(() => frames()).state, 'NOT SLOWER');
  assert.equal(main(() => frames(18)).state, 'NOT SLOWER', 'on the limit');
  assert.equal(main(() => frames(18.1)).state, 'SLOWER');
  assert.equal(main((nth) => frames(nth % 3 ? 17 : 21)).state, 'SLOWER', 'a third of the rounds');
  assert.equal(main((nth) => (nth % 8 ? frames() : frames(17, 1))).state, 'SLOWER', '12 stalls of 3840 frames');
  assert.equal(main((nth) => (nth % 12 ? frames() : frames(17, 1))).state, 'NOT SLOWER', '8 of 3840');
  const all = rounds((side, nth) => (nth % 4 ? frames() : frames(17, 1)));
  assert.match(judge(all, PANEL).text, /0\.63 %, are OVER the limit/, 'told, also where before has as many');
  assert.equal(judge(all, PANEL).state, 'NOT SLOWER');
});

test('no answer: too little, or the same code twice apart; what is over a limit is told all the same', () => {
  assert.match(main(() => undefined).text, /main has 0 frames in 0 rounds/);
  assert.match(main((nth) => (nth < 3 ? undefined : frames(20))).text, /in 84 rounds.*BESIDES, OVER A LIMIT.*\+3\.00/);
  assert.equal(main(() => frames(17, 0, 24)).state, 'NO ANSWER', '2304 frames');
  for (const again of [frames(18.5), frames(17, 2)]) {
    const all = rounds((side) => (side === 'again' ? again : frames()));
    assert.match(judge(all, PANEL).text, /^the same code twice/);
    assert.equal(judge(all, PANEL).state, 'NO ANSWER');
  }
  for (const what of WHAT) assert.equal(judge([], what).state, 'NO ANSWER');
  assert.equal(tooLittle([], PANEL, 1).length, 3);
  assert.deepEqual(tooLittle(rounds().filter(({ job }) => job === 1), PANEL, 1), []);
});

test('the sum reads the jobs’ logs, tells every side, and ends with 1 unless main is not slower everywhere', () => {
  const log = (/** @type {object[]} */ all) => all.map((one) =>
    `how main scrolls\tstep\t2026-12-25T08:00:00.0000000Z ROUND ${JSON.stringify(one)}`).join('\n');
  const sum = (/** @type {string} */ input) =>
    spawnSync(process.execPath, ['scripts/measure-main.mjs', 'sum'], { input, encoding: 'utf8' });
  assert.deepEqual(roundsIn(`${log(rounds())}\n${log(rounds())}`), rounds());
  const { status, stdout, stderr } = sum(log(rounds()));
  assert.equal(status, 0, stderr);
  assert.match(stdout, /main   3840 frames in 96 of 96 rounds, 0\.00 % over 50 ms, longest 17\.0, median 17\.0, /);
  assert.equal(sum('').status, 1);
  assert.equal(sum(log(rounds((side) => frames(side === 'main' ? 20 : 17)))).status, 1);
  assert.equal(summary(rounds().filter(({ job }) => job < 4)).good, false);
});

test('every page goes through the six orders equally often, and as many rounds as the rules count with', () => {
  for (const job of [1, 2, 3, 4]) for (const what of WHAT) {
    /** @type {Record<string, number>} */ const had = {};
    const mine = plan(job).filter(({ cases }) => cases.includes(what));
    for (const { sides } of mine) had[sides.join()] = (had[sides.join()] ?? 0) + 1;
    assert.equal(mine.length, CASES[what].rounds);
    assert.deepEqual(Object.values(had), Array(6).fill(mine.length / 6));
  }
});

test('what runs in the page can be read, the long page is long, and a draft gets the four jobs', () => {
  for (const code of [`${RECORD}\n${PASS}`, PASS, LOOP, READY]) assert.ok(new Script(code));
  assert.ok(longArticle().blocks.length > 60);
  const told = execFileSync(process.execPath, ['scripts/ci-list.mjs', 'plan', 'package.json'], { encoding: 'utf8',
    env: { ...process.env, DRAFT: 'true', GITHUB_OUTPUT: '' } });
  const { include } = JSON.parse(told.match(/^matrix=(.*)$/m)?.[1] ?? '');
  assert.deepEqual(include.map(({ run }) => run), [1, 2, 3, 4].map((n) => `node scripts/measure-main.mjs scroll ${n}`));
});
