// For a measurement, never merged. That measure-undo.mjs can build its arms, and says what its limits say. No browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { Script } from 'node:vm';
import { FRAMES } from '../test-support/press-frames.mjs';
import { RECORD } from '../test-support/press-recorder.mjs';
import * as page from './measure-undo-page.mjs';
import { ARMS, judge, PLAIN, rowOf, tooFew, TRACED } from './measure-undo-read.mjs';
import { rowsIn, summary } from './measure-undo-sum.mjs';
import { AFTER, change, CHANGES } from './measure-undo.mjs';

const FAST = { gap: 17.6, frames: 72, long: 0, hang: 0, moves: 40, jumps: 0, big: 1, usable: true };
const OF = { without: FAST, again: FAST, merged: FAST, slow: { ...FAST, gap: 34.9, long: 5, hang: 12, big: 13 } };
/** Both shares. @param {Record<string, object>} [other] what an arm has otherwise */
const rows = (other = {}) => [1, 2].flatMap((share) => ARMS.map((arm) => rowOf(share, arm,
  Array.from({ length: PLAIN + TRACED }, (_, i) => ({ arm, ...OF[arm], ...other[arm], traced: i >= PLAIN })))));

test('each change has its one place in the merged version, and the copy is another', () => {
  for (const [arm, changes] of Object.entries(CHANGES)) for (const one of changes) {
    const was = execFileSync('git', ['show', `${AFTER}:${one[0]}`], { encoding: 'utf8' });
    assert.notEqual(change(was, one), was, arm);
  }
});

test('green, red at each limit and not on it, and void where it can tell nothing', () => {
  const merged = (/** @type {object} */ more) => judge(rows({ merged: more })).verdict;
  assert.match(merged({}), /^GREEN: the merged version is 0 ms over the 17.6 .* 17.3 ms over/);
  assert.match(merged({ gap: 18.6 }), /^GREEN/);
  assert.match(merged({ gap: 18.7 }), /^RED.*1.1 ms slower/);
  assert.match(merged({ frames: 1000, long: 3 }), /^GREEN/);
  assert.match(merged({ frames: 1000, long: 4 }), /^RED.*0.40 per cent/);
  assert.match(merged({ hang: 1 }), /^RED.*data-hang changed 46 times/);
  assert.match(merged({ big: 2 }), /^RED.*2 big restyles/);
  assert.match(merged({ jumps: 1 }), /^RED.*jumps more often/);
  assert.match(judge(rows({ again: { gap: 18.7 } })).verdict, /^VOID.*1.1 ms apart/);
  assert.match(judge(rows({ slow: { gap: 21.5 } })).verdict, /^VOID.*only 3.9 ms slower/);
  assert.match(judge(rows({ slow: { hang: 0 } })).verdict, /^VOID.*nothing was tested/);
  assert.match(judge(rows().slice(0, 4)).verdict, /^VOID: too few rounds of without, again, slow, merged/);
  assert.deepEqual(tooFew(rows()), []);
  assert.deepEqual(tooFew(rows({ merged: { usable: false } })), ['merged', 'merged']);
});

test('the sum reads logs and notices, each row once', () => {
  const lines = rows().map((row) => `ROW ${JSON.stringify(row)}`);
  const log = lines.map((line) => `2026-12-25T03:00:00Z ##[notice]${line}`).join('\n');
  const notices = JSON.stringify(lines.map((message) => ({ title: 'x', message })));
  assert.deepEqual(rowsIn([log, lines.join('\n'), notices]), rows());
  assert.match(summary(rowsIn([notices])), /^GREEN[^]*Read: 2 of 2 shares\.$/);
  assert.match(summary([]), /^VOID/);
});

test('what runs in the page can be read, and a draft gets the two jobs', () => {
  for (const code of [RECORD + FRAMES, page.COUNT, page.LOOP, page.READY]) assert.ok(new Script(code));
  const told = execFileSync(process.execPath, ['scripts/ci-list.mjs', 'plan', 'package.json'], { encoding: 'utf8',
    env: { ...process.env, DRAFT: 'true', GITHUB_OUTPUT: '' } });
  const { include } = JSON.parse(told.match(/^matrix=(.*)$/m)?.[1] ?? '');
  assert.deepEqual(include.map(({ run }) => run), [1, 2].map((n) => `node scripts/measure-undo.mjs scroll ${n}`));
});
