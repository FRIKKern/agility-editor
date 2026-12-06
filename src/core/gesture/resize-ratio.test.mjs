// keepsShape, ratioOf and shapeRows on a synthetic grid: 12 columns of 40 px with 10 px gaps (column c from
// (c - 1) * 50), rows of 20 px with 10 px gaps (pitch 30). Areas are [r0, c0, r1, c1] with exclusive ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../../geometry/snapshot.js';
import { keepsShape, ratioOf, shapeRows } from './resize-ratio.js';

/** @typedef {import('./resize-ratio.js').Area} Area */
const m = snapshot({ left: 0, cols: Array(12).fill(40), rows: Array(8).fill(20), columnGap: 10, rowGap: 10 });

/** @type {[string, { shiftKey?: boolean }, string, boolean][]} */
const KEEPS = [
  ['Shift on a south-east corner', { shiftKey: true }, 'se', true],
  ['Shift on a north-west corner', { shiftKey: true }, 'nw', true],
  ['Shift on a side handle', { shiftKey: true }, 'e', false],
  ['Shift on the north side', { shiftKey: true }, 'n', false],
  ['a corner without Shift', { shiftKey: false }, 'se', false],
  ['no shiftKey at all', {}, 'ne', false],
];
for (const [what, e, dir, want] of KEEPS) test(`keepsShape: ${what}`, () => assert.equal(keepsShape(e, dir), want));

test('ratioOf: width over height, 0 for no height', () => {
  assert.equal(ratioOf({ width: 100, height: 50 }), 2);
  assert.equal(ratioOf({ width: 30, height: 60 }), 0.5);
  assert.equal(ratioOf({ width: 30, height: 0 }), 0);
});

// Columns 1 to 3 (c0 1, c1 3) draw 90 px; n rows draw 30n - 10 px.
/** @type {[string, number, Area, string, Area][]} what, ratio, area, dir, want */
const CASES = [
  ['no ratio leaves the area', 0, [2, 1, 3, 3], 'se', [2, 1, 3, 3]],
  ['square: 90 px wide is 3 rows', 1, [2, 1, 3, 3], 'se', [2, 1, 5, 3]],
  ['tall: 180 px high is 6 rows', 0.5, [2, 1, 3, 3], 'sw', [2, 1, 8, 3]],
  ['the gap counts: 100 px high is 4 rows, not 3', 0.9, [2, 1, 3, 3], 'se', [2, 1, 6, 3]],
  ['a north corner moves the start row', 1, [5, 1, 9, 3], 'ne', [6, 1, 9, 3]],
  ['a north corner stops at the grid top', 0.5, [2, 1, 4, 3], 'nw', [1, 1, 4, 3]],
  ['very wide still keeps one row', 100, [2, 1, 6, 3], 'se', [2, 1, 3, 3]],
];

const failing = (fn) => CASES.filter(([, ratio, area, dir, want]) => {
  try { assert.deepEqual(fn(m, ratio, area, dir), want); return false; } catch { return true; }
}).map(([what]) => what);

for (const [what, ratio, area, dir, want] of CASES)
  test(`shapeRows: ${what}`, () => assert.deepEqual(shapeRows(m, ratio, area, dir), want));

test('a broken twin that forgets the row gap fails a case', () => {
  const twin = (g, ratio, [r0, c0, r1, c1], dir) => {
    if (!ratio) return [r0, c0, r1, c1];
    const rows = Math.max(1, Math.round((g.colEnd[c1 - 2] - g.colStart[c0 - 1]) / ratio / g.pitch));
    return dir.includes('n') ? [Math.max(1, r1 - rows), c0, r1, c1] : [r0, c0, r0 + rows, c1];
  };
  assert.deepEqual(failing(shapeRows), []);
  assert.ok(failing(twin).includes('the gap counts: 100 px high is 4 rows, not 3'), 'the gapless twin passed');
});
