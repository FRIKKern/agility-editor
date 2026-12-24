// For a measurement, never merged. That measure-undo.mjs can build its arms, and says what its limits say. No browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { mountLineSaid } from '../src/chrome/panel-line-said.js';
import { FRAMES } from '../test-support/press-frames.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import * as page from './measure-undo-page.mjs';
import { ARMS, bigRestyles, decide, judge, LIMITS, readPass, rowOf, tooFew } from './measure-undo-read.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';
import { AFTER, apart, change, CHANGES } from './measure-undo.mjs';

const FAST = { gap: 16.9, frames: 72, long: 0, hang: 0, moves: 40, jumps: 0, usable: true };
const SLOWER = { ...FAST, gap: 28.8, frames: 34, long: 2, hang: 24 };
const OF = { without: FAST, again: FAST, with: SLOWER, mend: FAST, 'no-rule': { ...FAST, hang: 24 } };
/** All five shares of a window. @param {Record<string, object>} [other] what an arm has otherwise */
const rows = (other = {}, window = 'phone') => [1, 2, 3, 4, 5].flatMap((share) => ARMS.map((arm) => {
  const one = { window, arm, ...OF[arm], ...other[arm] };
  return rowOf(share, window, arm, [...Array.from({ length: 8 }, () => ({ ...one })),
    { ...one, traced: true, big: arm === 'with' ? 13 : 1, ...other[arm] }]);
}));

test('each change has its one place in #1101 with the mend, and the copy is another', () => {
  for (const [arm, changes] of Object.entries(CHANGES)) {
    /** @type {Record<string, string>} */ const files = {};
    for (const one of changes) {
      files[one[0]] ??= execFileSync('git', ['show', `${AFTER}:${one[0]}`], { encoding: 'utf8' });
      const was = files[one[0]];
      files[one[0]] = change(was, one);
      assert.notEqual(files[one[0]], was, arm);
    }
  }
  assert.throws(() => change('a a', ['file', 'a', 'b']), /one place/);
});

test('green, with what the rule carries', () => {
  assert.match(judge(rows(), 'phone').verdict,
    /^phone: GREEN, the mend is 0 ms over 16.9\..* 11.9 ms over.*carries it/);
  assert.match(judge(rows({ 'no-rule': { gap: 25 } }), 'phone').verdict, /GREEN.*not all of it: .* 8.1 ms slower/);
});

test('red at each limit, and not on it', () => {
  const says = (/** @type {object} */ mend) => judge(rows({ mend }), 'phone').verdict;
  assert.match(says({ gap: 17.9 }), /GREEN/);
  assert.match(says({ gap: 18 }), /RED.*1.1 ms slower/);
  assert.match(says({ frames: 1000, long: 3 }), /GREEN/);
  assert.match(says({ frames: 1000, long: 4 }), /RED.*0.40 per cent/);
  assert.match(says({ hang: 1 }), /RED.*data-hang changed 45 times/);
  assert.match(says({ big: 2 }), /RED.*2 big restyles/);
  assert.match(says({ jumps: 1 }), /RED.*jumps more often/);
});

test('void where it can tell nothing', () => {
  const says = (/** @type {Record<string, object>} */ other) => judge(rows(other), 'phone').verdict;
  assert.match(says({ again: { gap: 17.9 } }), /GREEN/);
  assert.match(says({ again: { gap: 18 } }), /VOID.*1.1 ms apart/);
  assert.match(says({ with: { gap: 19 } }), /VOID.*nothing to mend/);
  assert.match(says({ mend: { usable: false } }), /VOID, too few rounds of mend/);
  assert.match(judge(rows().filter(({ share }) => share < 5), 'phone').verdict, /VOID, too few/);
  assert.equal(LIMITS.long, 0.3);
});

test('a window where nothing was tested is void, never green', () => {
  // The reader's row: all arms equal.
  const same = Object.fromEntries(ARMS.map((arm) => [arm, { ...FAST, big: 1 }]));
  const wide = judge(rows(same, 'wide'), 'wide');
  assert.equal(wide.state, 'VOID');
  assert.match(wide.verdict, /^wide: VOID, not measured at 1024 px: .*data-hang changed 0 times in 45 rounds/);
  assert.equal(judge(rows(same), 'phone').state, 'VOID');
  // Once by chance is no test either. Once a round is.
  const once = rows({}, 'wide').map((row) => (row.arm === 'with' ? { ...row, hang: Number(row.share === 1) } : row));
  assert.equal(judge(once, 'wide').state, 'VOID');
  assert.equal(judge(rows({ with: { hang: 1 } }, 'wide'), 'wide').state, 'GREEN');
});

test('wide is held against its own arms without #1101, the phone against what was measured there', () => {
  const says = (/** @type {Record<string, object>} */ other, window = 'wide') => judge(rows(other, window), window);
  const every = (/** @type {object} */ more) => Object.fromEntries(ARMS.map((arm) => [arm, more]));
  // The reader's row: big restyles in every arm.
  assert.equal(says(every({ big: 9 })).state, 'GREEN');
  assert.equal(says({ ...every({ big: 9 }), mend: { big: 10 } }).state, 'GREEN');
  assert.match(says({ ...every({ big: 9 }), mend: { big: 11 } }).verdict, /RED.*11 big restyles.*without #1101 9/);
  assert.equal(says(every({ big: 9 }), 'phone').state, 'RED');
  // Slow frames in every arm.
  const slow = every({ frames: 1000, long: 20 });
  assert.equal(says(slow).state, 'GREEN');
  assert.equal(says({ ...slow, mend: { frames: 1000, long: 23 } }).state, 'GREEN');
  assert.match(says({ ...slow, mend: { frames: 1000, long: 24 } }).verdict,
    /RED.*2.40 per cent .*without #1101 2.00/);
  // What is the mend's own fault is red there too.
  assert.match(says({ mend: { hang: 1 } }).verdict, /RED.*data-hang changed 45 times/);
  assert.match(says({ mend: { gap: 18 } }).verdict, /RED.*1.1 ms slower/);
  assert.match(says({ mend: { jumps: 1 } }).verdict, /RED.*jumps more often/);
  // Hardly slower without the mend: nothing is said of what carries it.
  assert.match(says({ with: { gap: 17.5 } }).verdict, /GREEN.*too little to tell/);
});

test('a share that is missing makes its window void', () => {
  const four = (/** @type {string} */ window) => rows({}, window).filter(({ share }) => share !== 3);
  assert.match(judge(four('wide'), 'wide').verdict, /VOID, not measured at 1024 px: too few rounds of without, again/);
  assert.match(judge(four('phone'), 'phone').verdict, /^phone: VOID, too few rounds/);
  assert.match(judge([], 'wide').verdict, /VOID, not measured at 1024 px/);
});

test('a red window stops the mend, a void wide one does not and is no pass', () => {
  const of = (/** @type {string} */ state) => ({ state });
  assert.equal(decide(of('GREEN'), of('GREEN')), 'The mend: HOLDS on the phone, and at 1024 px');
  assert.equal(decide(of('GREEN'), of('VOID')), 'The mend: HOLDS on the phone, not measured at 1024 px');
  assert.match(decide(of('GREEN'), of('RED')), /STOPPED, red at 1024 px/);
  assert.match(decide(of('VOID'), of('RED')), /STOPPED, red at 1024 px/);
  assert.match(decide(of('RED'), of('GREEN')), /STOPPED, red at the phone/);
  assert.match(decide(of('VOID'), of('GREEN')), /NO ANSWER/);
});

test('wide can not make the job red, nor hold it: the phone can', async () => {
  const failed = { usable: false };
  assert.deepEqual(tooFew([...rows(), ...rows(Object.fromEntries(ARMS.map((arm) => [arm, failed])), 'wide')]), []);
  assert.deepEqual(tooFew(rows({ mend: failed })), Array(5).fill('phone mend'));
  assert.equal(await apart('WIDE', async () => {}, 1000), '');
  assert.equal(await apart('WIDE', () => { throw new Error('Chrome is gone'); }, 1000), 'Chrome is gone');
  assert.equal(await apart('WIDE', () => new Promise(() => {}), 20), 'it took too long');
});

test('the sum reads logs and notices, each row once, and begins with the verdicts', () => {
  const see = ['forced', 'wheel'].flatMap((how) => ['without', 'mend', 'along'].map((arm) => ({ how, arm, rounds: 20,
    inGap: 20, went: 20, px: 0, back: 0, lost: how === 'forced' ? 0 : 'not measured', failed: 0 })));
  const all = [...rows(), ...rows({}, 'wide'), ...see];
  const lines = all.map((row) => `ROW ${JSON.stringify(row)}`);
  const log = lines.map((line) => `job\tstep\t2026-12-24T20:00:00Z ##[notice]${line}`).join('\n');
  const notices = JSON.stringify(lines.map((message) => ({ title: 'phone', message })));
  assert.deepEqual(rowsIn([log, lines.join('\n'), notices]), all);
  const told = summary(rowsIn([notices])).split('\n');
  assert.deepEqual(told.slice(0, 5).map((line) => line.split(/[.,] /)[0]),
    ['The mend: HOLDS on the phone', 'phone: GREEN', 'wide: GREEN', 'p-see', 'p-see']);
  assert.equal(told.length, 16);
  assert.match(told[15], /5 of 5/);
  assert.ok(Math.max(...lines.map((line) => line.length)) < 400);
  assert.match(summary([]), /^The mend: NO ANSWER.*\nphone: VOID.*\nwide: VOID.*\np-see, forced: VOID/);
});

test('a pass and a trace are read', () => {
  const frames = Array.from({ length: 10 }, (_, i) => [i * 20 + (i > 8 ? 40 : 0), 0, 300 - 3 * i, 500 + 3 * i,
    600 + (i > 4 ? 90 : 0), 400]);
  assert.deepEqual(readPass(frames), { usable: true, frames: 9, gap: 24.4, long: 1, moves: 9, jumps: 1 });
  assert.equal(readPass(frames.map(([at]) => [at, 0, 5, 0, 0, 0])).usable, false);
  const mark = (/** @type {string} */ name, /** @type {number} */ ts) => ({ name, ts, cat: 'blink.user_timing', pid: 1,
    tid: 1 });
  const style = (/** @type {number} */ ts, /** @type {number} */ elementCount) => ({ name: 'UpdateLayoutTree', ts,
    pid: 1, tid: 1, args: { elementCount } });
  assert.equal(bigRestyles([mark('pass scrolled', 1), style(0, 231), style(2, 231), style(3, 6),
    mark('end scrolled', 4), style(5, 231)]), 1);
  assert.throws(() => bigRestyles([mark('pass scrolled', 1), mark('end scrolled', 4)]), /no restyle/);
});

test('what runs in the page can be read, and the long message is an answer in its place', async () => {
  for (const code of [RECORD + FRAMES, page.COUNT, page.FORCED, page.LOOP, page.READY, page.SAY,
    page.HOLDS(page.PUBLISH)]) assert.ok(new Script(code));
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const { window: win } = new JSDOM('<bp-agility><div data-slot=agility-bar></div></bp-agility><div id=panel></div>',
    { runScripts: 'outside-only' }), doc = win.document, editor = doc.querySelector('bp-agility');
  const draw = mountLineSaid({ editor, panel: doc.querySelector('#panel'), closed: () => true, open() {} });
  win.HTMLElement.prototype.checkVisibility = function () { return !this.closest('[hidden]'); };
  win.eval(page.COUNT);
  assert.equal(await win.eval(page.SAY), true);
  draw();
  const box = [...doc.querySelectorAll('[data-slot=agility-said-line] > div')].find((one) => !one.hidden);
  assert.match(box.textContent, /^The photo .* is lost\.$/);
  assert.equal(win.hangs, 0);
  doc.querySelector('[data-slot=agility-said]').toggleAttribute('data-hang');
  await Promise.resolve();
  assert.equal(win.hangs, 1);
});

test('a draft gets the seven jobs of the measurement', () => {
  const told = execFileSync(process.execPath, ['scripts/ci-list.mjs', 'plan', 'package.json'], { encoding: 'utf8',
    env: { ...process.env, DRAFT: 'true', GITHUB_OUTPUT: '' } });
  const { include } = JSON.parse(told.match(/^matrix=(.*)$/m)?.[1] ?? '');
  assert.deepEqual(include.map(({ run }) => run.replace('node scripts/measure-undo.mjs ', '')),
    ['scroll 1', 'scroll 2', 'scroll 3', 'scroll 4', 'scroll 5', 'see forced', 'see wheel']);
  assert.equal(new Set(include.map(({ place }) => place)).size, 7);
});
