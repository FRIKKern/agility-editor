// For a measurement, never merged. That measure-undo.mjs can build its arms, and says what its limits say. No browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { FRAMES } from '../test-support/press-frames.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import { ALL, as, bothOf, bothWays, DISTANCE, JOBS, judgeEqual, order } from './measure-undo-equal.mjs';
import * as page from './measure-undo-page.mjs';
import { judge, PLAIN, tooFew, TRACED } from './measure-undo-read.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';
import { AFTER, change, CHANGES } from './measure-undo.mjs';

const FAST = { gap: 17.6, frames: 72, long: 0, moves: 20, jumps: 0, label: 66, usable: true };
const SLOW = { ...FAST, gap: 34.9, long: 5 };
const SHARES = Array.from({ length: JOBS }, (_, i) => i + 1);
/** All shares. @param {(arm: string, share: number) => object} [other] what an arm has otherwise there, both ways
 * @param {(arm: string, share: number) => object} [whole] and in the whole round */
const rows = (other = () => ({}), whole = () => ({})) => SHARES.flatMap((share) => ALL.map((arm) => {
  const read = { ...(arm === 'slow' ? SLOW : FAST), ...other(arm, share) };
  return bothOf(share, arm, Array.from({ length: PLAIN + TRACED }, (_, i) => ({ arm, old: read, equal: read,
    start: 190, by: 66, hang: arm === 'slow' ? 12 : 0, big: arm === 'slow' ? 13 : 1, ...whole(arm, share),
    traced: i >= PLAIN })));
}));
const only = (/** @type {string} */ one, /** @type {object} */ more) => (/** @type {string} */ arm) =>
  (arm === one ? more : {});
const equal = (/** @type {any[]} */ all, arm = 'merged') => judgeEqual(as(all, arm)).verdict;

/** One round of a page that takes `dear` ms a frame while the panel gives back its room, and `cheap` after it. The
 * wheel goes on evenly, so a slower frame scrolls further. @param {number} start scrollY */
function pass(start, dear, cheap = 16.7, room = 66) {
  const rounds = [[0, 0, start, 500, 600, 380], [16, 16, start, 500, 600, 380]];
  for (let at = 16, y = start; y > 30;) {
    const took = start - y < room ? dear : cheap;
    at += took;
    y = Math.max(0, y - took * 3 / 16);
    const label = 500 + Math.min(room, start - y);
    rounds.push([at, at, y, label, label + 100, 380]);
  }
  return bothWays(rounds);
}

test('a long and a short round of the same page: the old way tells them apart, an equal distance does not', () => {
  for (const dear of [20.9, 28.4, 34]) {
    const long = pass(260, dear), short = pass(190, dear);
    assert.ok(long.old.frames > short.old.frames * 1.2);
    assert.ok(short.old.gap > long.old.gap, `${short.old.gap} and ${long.old.gap} for the same page`);
    assert.deepEqual([short.equal, short.start, long.start], [long.equal, 190, 260]);
  }
  assert.ok(pass(190, 28.4).old.gap - pass(260, 28.4).old.gap > 1, 'over the limit by the length alone');
});

test('over an equal distance a slower page is still slower, however long its round', () => {
  assert.ok(pass(190, 31).equal.gap - pass(260, 25).equal.gap > 1);
  assert.ok(pass(260, 31).equal.gap - pass(190, 25).equal.gap > 1);
  assert.ok(pass(190, 24, 20).equal.gap - pass(260, 24).equal.gap > 1, 'also where only the cheap frames are slower');
});

test('a round that never came so far is not used', () => {
  const { old, equal: read } = pass(DISTANCE + 25, 20);
  assert.deepEqual([old.usable, read], [true, { usable: false, short: true }]);
  assert.equal(pass(DISTANCE + 35, 20).equal.usable, true);
  assert.deepEqual(bothWays([[0, 0, 200, 1, 1, 1], [16, 16, 200, 1, 1, 1]]).equal, { usable: false, short: true });
});

test('each change has its one place in the merged version, and the copy is another', () => {
  for (const [arm, changes] of Object.entries(CHANGES)) for (const one of changes) {
    const was = execFileSync('git', ['show', `${AFTER}:${one[0]}`], { encoding: 'utf8' });
    assert.notEqual(change(was, one), was, arm);
  }
});

test('both ways: green, red at each limit and not on it, and void where nothing was tested', () => {
  const before = (/** @type {any[]} */ all, /** @type {string} */ arm) =>
    judge(as(all, arm).map(({ old }) => old)).verdict;
  for (const arm of ['merged', 'next']) for (const read of [equal, before]) {
    const has = (/** @type {object} */ more, whole = {}) => read(rows(only(arm, more), only(arm, whole)), arm);
    assert.match(has({}), /^GREEN: the merged version is 0 ms over the 17.6 .* 17.3 ms over/);
    assert.match(has({ gap: 18.6 }), /^GREEN/);
    assert.match(has({ gap: 18.7 }), /^RED.*1.1 ms slower/);
    assert.match(has({ frames: 1000, long: 3 }), /^GREEN/);
    assert.match(has({ frames: 1000, long: 4 }), /^RED.*0.40 per cent/);
    assert.match(has({}, { hang: 1 }), /^RED.*data-hang changed 92 times/);
    assert.match(has({}, { big: 2 }), /^RED.*2 big restyles/);
    assert.match(has({ jumps: 1 }), /^RED.*jumps more often/);
    assert.match(read(rows(only('slow', { gap: 21.5 })), arm), /^VOID.*only 3.9 ms slower/);
    assert.match(read(rows(undefined, only('slow', { hang: 0 })), arm), /^VOID.*nothing was tested/);
  }
  assert.match(equal(rows(only('next', { gap: 30 }))), /^GREEN/, 'one arm says nothing of the other');
});

test('a share where the same code is over 1 ms apart is left out and named, and hides no slow arm', () => {
  const noisy = (/** @type {number} */ many, /** @type {number} */ merged) => rows((arm, share) =>
    (share > many ? {} : arm === 'again' ? { gap: 18.7 } : arm === 'merged' ? { gap: merged } : {}));
  for (const many of [1, 2]) {
    assert.match(equal(noisy(many, 17.6)), /^GREEN.*Share 1 is left out.*without 17\.6, again 18\.7, with #1123 17\.6/);
    assert.match(equal(noisy(many, 19.7)), /^GREEN/, 'on the limit over the slower of the two');
    assert.match(equal(noisy(many, 19.8)), /^VOID: in share 1 the merged arm is 1\.1 ms over the slower/);
    assert.match(equal(noisy(many, 40)), /^VOID: in share 1 the merged arm is 21\.3 ms .*Share 1 is left out.* 40\.0/);
  }
  for (const merged of [17.6, 40]) {
    assert.match(equal(noisy(3, merged)), /^VOID: 1 of 4 shares can answer, and 2 must/);
    assert.match(summary(noisy(1, merged)), /share 1: .*CAN'T ANSWER/);
  }
  assert.match(equal(rows(only('again', { gap: 18.6 }))), /^GREEN/, 'on the limit it can');
});

test('the only red share of run 51705835708 beside three quiet ones is not green', () => {
  /** @type {Record<string, number>} */
  const real = { without: 20.9, again: 22.55, merged: 24.7, next: 24.7, slow: 44.5 };
  const all = rows((arm, share) => (share === 1 ? { gap: real[arm] } : {}));
  for (const arm of ['merged', 'next']) {
    assert.match(equal(all, arm), /^VOID: in share 1 the merged arm is 2\.2 ms over the slower/);
    assert.match(equal(all, arm), /Share 1 is left out.*without 20\.9, again 22\.6, with #1123 24\.7/);
  }
});

test('what no machine is too uneven to tell is red in every share, also one that is left out', () => {
  const noisy = (/** @type {string} */ arm, /** @type {number} */ share) =>
    (share === 1 && arm === 'again' ? { gap: 18.7 } : {});
  const first = (/** @type {object} */ more) => (/** @type {string} */ arm, /** @type {number} */ share) =>
    (share === 1 && arm === 'merged' ? more : {});
  const read = (/** @type {object} */ more) => equal(rows((arm, share) =>
    ({ ...noisy(arm, share), ...first(more)(arm, share) })));
  assert.match(equal(rows(noisy, first({ hang: 1 }))), /^RED.*data-hang changed 23 times/);
  assert.match(equal(rows(noisy, first({ big: 2 }))), /^RED.*2 big restyles/);
  assert.match(read({ jumps: 1 }), /^RED.*jumps more often/);
  assert.match(read({ frames: 100, long: 9 }), /^RED.* per cent of its frames over 50 ms/);
  assert.match(read({}), /^GREEN/);
});

test('each arm follows each other arm equally often, and stands equally often in each place', () => {
  for (const share of SHARES) {
    /** @type {Record<string, number>} */ const pairs = {};
    /** @type {Record<string, number>} */ const places = {};
    for (let round = 0; round < PLAIN; round++) order(round + share).forEach((arm, i, all) => {
      places[`${arm} ${i}`] = (places[`${arm} ${i}`] ?? 0) + 1;
      if (i) pairs[`${all[i - 1]} ${arm}`] = (pairs[`${all[i - 1]} ${arm}`] ?? 0) + 1;
    });
    assert.deepEqual([Object.keys(pairs).length, [...new Set(Object.values(pairs))]], [20, [4]]);
    assert.deepEqual([Object.keys(places).length, [...new Set(Object.values(places))]], [25, [4]]);
  }
});

test('void: too few rounds, other work, or machines too unlike to be put together', () => {
  assert.match(equal(rows((arm, share) => (arm === 'merged' && share === 2 ? { usable: false, short: true } : {}))),
    /^VOID: too few rounds of merged 2/);
  assert.match(equal(rows(only('merged', { label: 71 }))), /^GREEN/);
  assert.match(equal(rows(only('merged', { label: 71.1 }))), /^VOID: the label moved 71.1 px .* and 66 /);
  assert.match(equal(rows(only('merged', { label: 80, gap: 20 }))),
    /^VOID: the label moved 80 px .*Besides, the merged version: 2\.4 ms slower/, 'and hides no red');
  assert.match(equal(rows().filter(({ share }) => share < 4)), /^VOID: 3 of 4 shares are read/);
  assert.match(equal(rows(only('merged', { gap: 20 })).filter(({ share }) => share < 4)),
    /^VOID: 3 of 4 shares are read\. .*Besides, the merged version: 2\.4 ms slower/);
  // Two fast machines and two slow ones. 0.6 ms a machine, and the heap's middle falls between them.
  const unlike = (more = {}) => rows((arm, share) => {
    const own = share < 3 ? 17.6 : 24;
    if (arm === 'slow') return { gap: own + 17 };
    return arm === 'merged' ? { gap: share === 2 ? 20 : own + 0.1, ...more } : { gap: own };
  });
  assert.match(equal(unlike()), /^VOID: all rounds together are over 1 ms.*Each share by itself: \+0.68 ms/);
  assert.match(equal(unlike({ jumps: 1 })), /^RED: .*the label jumps more often\. All rounds together are over 1 ms/);
  assert.deepEqual(tooFew(rows().map((one) => one.equal)), []);
});

test('the sum reads logs and notices, each row once, and tells both ways', () => {
  const lines = rows().map((row) => `ROW ${JSON.stringify(row)}`);
  const log = lines.map((line) => `2026-12-25T03:00:00Z ##[notice]${line}`).join('\n');
  const notices = JSON.stringify(lines.map((message) => ({ title: 'x', message })));
  assert.deepEqual(rowsIn([log, lines.join('\n'), notices]), rows());
  const told = summary(rowsIn([notices]));
  assert.match(told, /^WITH #1123\n {2}EQUAL {4}GREEN.*\n {2}OLD WAY {2}GREEN.*\nWITH #1123 and #1125\n/);
  assert.match(told, /\nRead: 4 of 4 shares\.$/);
  assert.match(told, /in px, for each share\n {2}without {2}190 66, 190 66, 190 66, 190 66\n/);
  assert.match(summary(rows(only('without', { frames: 100, long: 1 }))), /without .* 1\.00 per cent, over the 0\.3/);
  assert.match(summary([]), /EQUAL {4}VOID/);
  assert.ok(Math.max(...lines.map(({ length }) => length)) < 3000, 'a row has room in a notice');
});

test('what runs in the page can be read, and a draft gets the four jobs', () => {
  for (const code of [RECORD + FRAMES, page.COUNT, page.LOOP, page.READY]) assert.ok(new Script(code));
  const told = execFileSync(process.execPath, ['scripts/ci-list.mjs', 'plan', 'package.json'], { encoding: 'utf8',
    env: { ...process.env, DRAFT: 'true', GITHUB_OUTPUT: '' } });
  const { include } = JSON.parse(told.match(/^matrix=(.*)$/m)?.[1] ?? '');
  assert.deepEqual(include.map(({ run }) => run), SHARES.map((n) => `node scripts/measure-undo.mjs scroll ${n}`));
});
