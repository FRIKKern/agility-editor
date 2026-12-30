// Gaps between areas and equal-gap marks, on synthetic areas [rowStart, colStart, rowEnd, colEnd] with exclusive ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gaps, equalGaps, spacingMarks } from './gaps.js';

/** @typedef {import('./gaps.js').Area} Area */
/** @type {[string, Area, Area, object][]} */
const CASES = [
  ['overlapping on both axes gives null', [1, 1, 3, 3], [2, 2, 4, 4], { col: null, row: null }],
  ['adjacent columns give n 0', [1, 1, 2, 3], [1, 3, 2, 5], { col: { n: 0, from: 3, to: 3 }, row: null }],
  ['two empty columns between', [1, 1, 2, 3], [1, 5, 2, 6], { col: { n: 2, from: 3, to: 5 }, row: null }],
  ['b before a on the axis', [4, 6, 5, 8], [1, 1, 2, 3],
    { col: { n: 3, from: 3, to: 6 }, row: { n: 2, from: 2, to: 4 } }],
  ['adjacent rows give n 0', [1, 1, 3, 2], [3, 1, 4, 2], { col: null, row: { n: 0, from: 3, to: 3 } }],
];

test('gaps: every case holds', () => {
  for (const [name, a, b, want] of CASES) assert.deepEqual(gaps(a, b), want, name);
});

test('equal gaps on both sides of the target: both are marked', () => {
  const marks = equalGaps([1, 4, 2, 6], [[1, 1, 2, 2], [1, 8, 2, 10]], 'cols');
  assert.deepEqual(marks.map(({ axis, from, to, n }) => ({ axis, from, to, n })), [
    { axis: 'cols', from: 2, to: 4, n: 2 },
    { axis: 'cols', from: 6, to: 8, n: 2 },
  ]);
});

test('unequal gaps: nothing is marked', () => {
  assert.deepEqual(equalGaps([1, 4, 2, 6], [[1, 1, 2, 2], [1, 9, 2, 10]], 'cols'), []);
  assert.deepEqual(spacingMarks([1, 4, 2, 6], [[1, 1, 2, 2], [1, 9, 2, 10]]), []);
});

test('rows: equal gaps above and below are marked on the rows axis', () => {
  const marks = spacingMarks([4, 1, 5, 3], [[1, 1, 3, 3], [6, 1, 7, 3]]);
  assert.deepEqual(marks.map(({ axis, from, to, n }) => ({ axis, from, to, n })), [
    { axis: 'rows', from: 3, to: 4, n: 1 },
    { axis: 'rows', from: 5, to: 6, n: 1 },
  ]);
});

test('areas off the cross span are not neighbours', () => {
  assert.deepEqual(equalGaps([1, 4, 2, 6], [[3, 1, 4, 2], [1, 8, 2, 10]], 'cols'), []);
});
