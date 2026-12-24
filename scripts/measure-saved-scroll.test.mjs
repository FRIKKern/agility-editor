// For a measurement, never merged. Made-up rounds: what counts, and what its judge says. No browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ARMS, judge, ORDERS, table, voidOf } from './measure-saved-scroll-read.mjs';

const SAVE = ['reveal src/chrome/block-inspector-row.js:84', 'saved src/chrome/standalone-panels.js:43'];
/** One round as the page tells it. `lost`: the button is gone at the press. `callers`: who moved the page then.
 * @param {string} order @param {{ lost?: boolean, callers?: string[], more?: object }} [made] */
function row(order, { lost = false, callers = SAVE, more = {} } = {}) {
  const at = (/** @type {number} */ ms, gone = false) => ({ ms, y: gone ? 80 : 700, window: 900, focus: 'div p1',
    block: { top: gone ? 60 : -560 }, button: { top: gone ? 1070 : 450 }, centre: gone ? 'nothing' : 'button' });
  const late = order === 'A' || order === 'L';
  return { arm: 'main', order, round: 1, held: 1, sent: 1, waited: 1, newRev: true, before: at(90),
    scrolled: at(140), settled: at(400), end: at(800, lost),
    pressed: lost ? 'the button did not hold still to be pressed in 2500 ms: it is under nothing' : 'opened the form',
    log: [{ ms: 100, what: 'scroll' }, { ms: late ? 500 : 50, what: 'answer given' },
      { ms: 200, what: order === 'L' ? 'picture load' : 'picture error' },
      ...lost ? [{ ms: 505, what: 'moved', call: 'scrollIntoView', callers }] : []], ...more };
}
/** Every round of both versions. @param {(order: string, n: number) => any} made */
const rounds = (made) => ARMS.flatMap((arm) => Object.entries(ORDERS).flatMap(([order, want]) =>
  Array.from({ length: want }, (_, n) => ({ ...made(order, n), arm }))));
const verdict = (/** @type {any[]} */ rows) => judge(rows, 'main').lines.at(-1)?.split('.')[0];
const late = (/** @type {string} */ order) => order === 'A' || order === 'L';

test('proven, refuted, not settled and not measured', () => {
  assert.equal(verdict(rounds((order) => row(order, { lost: late(order) }))), 'VERDICT main: PROVEN');
  assert.equal(verdict(rounds((order) => row(order))), 'VERDICT main: REFUTED');
  assert.equal(verdict(rounds((order, n) => row(order, { lost: late(order) && n > 0 }))), 'VERDICT main: NOT SETTLED');
  // The button goes in B too, or something else than the save moved the page.
  assert.equal(verdict(rounds((order) => row(order, { lost: true }))), 'VERDICT main: NOT SETTLED');
  assert.equal(verdict(rounds((order) => row(order, { lost: late(order), callers: [] }))), 'VERDICT main: NOT SETTLED');
  const short = rounds((order) => row(order, { lost: late(order) })).slice(1);
  assert.equal(verdict(short), 'VERDICT main: NOT MEASURED');
  assert.equal(judge(short, 'main').measured, false);
  assert.equal(judge([], 'train').measured, false);
});

test('a round that proves nothing is void', () => {
  for (const order of Object.keys(ORDERS)) assert.equal(voidOf(row(order)), '', order);
  for (const more of [{ failed: 'timed out' }, { held: 0 }, { sent: 0 }, { newRev: false }, { log: [] }]) {
    assert.ok(voidOf(row('A', { more })), JSON.stringify(more));
  }
  assert.match(voidOf({ ...row('A'), log: row('B').log }), /before the scroll/);
  assert.match(voidOf({ ...row('B'), log: row('A').log }), /after the scroll/);
  assert.match(voidOf(row('P', { more: { waited: 0 } })), /did not fail/);
  assert.match(voidOf({ ...row('L'), log: row('A').log }), /did not load/);
});

test('the table names who moved the page, and why a round is void', () => {
  const text = table([row('A', { lost: true }), row('B'), row('A', { more: { held: 0 } })]);
  assert.match(text, /THE SAVE: scrollIntoView in reveal src\/chrome\/block-inspector-row\.js:84/);
  assert.match(text, /button > button > nothing .* is under nothing/);
  assert.match(text, /VOID: saves sent: 1, answers held: 0/);
});
