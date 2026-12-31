// dragAxis on synthetic pointer moves: Shift locks the axis the pointer moved most along.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragAxis } from './drag-axis.js';

/** @type {[string, number, number, boolean, 'rows' | 'cols' | null][]} what, dx, dy, shift, want */
const CASES = [
  ['sideways with Shift keeps the rows', 10, 0, true, 'rows'],
  ['up and down with Shift keeps the columns', 0, 10, true, 'cols'],
  ['mostly sideways', 10, 3, true, 'rows'],
  ['mostly up, negative dy', 3, -10, true, 'cols'],
  ['mostly sideways, negative dx', -10, 4, true, 'rows'],
  ['a tie keeps the rows', 5, 5, true, 'rows'],
  ['no move yet locks nothing', 0, 0, true, null],
  ['without Shift nothing is locked', 10, 0, false, null],
];

const failing = (fn) => CASES.filter(([, dx, dy, shift, want]) => fn(dx, dy, shift) !== want).map(([what]) => what);

for (const [what, dx, dy, shift, want] of CASES)
  test(`dragAxis: ${what}`, () => assert.equal(dragAxis(dx, dy, shift), want));

test('a broken twin with the comparison flipped fails a case', () => {
  const twin = (dx, dy, shift) => (!shift || (!dx && !dy) ? null : Math.abs(dx) <= Math.abs(dy) ? 'rows' : 'cols');
  assert.deepEqual(failing(dragAxis), []);
  assert.ok(failing(twin).includes('sideways with Shift keeps the rows'), 'the flipped twin passed every case');
});
