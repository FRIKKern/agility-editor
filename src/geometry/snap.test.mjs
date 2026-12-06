import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from './snapshot.js';
import { snapColumn, snapRow } from './snap.js';

// A synthetic grid: 24 columns of 40 px with 10 px gaps from x = 0, so line l sits at (l - 1) * 50 and line 25 at 1200.
// An inner track's half is 20; an outer track's is (40 - 10 + 1) / 2 = 15.5.
const cols = snapshot({ left: 0, cols: Array(24).fill(40), rows: [20], columnGap: 10, rowGap: 10 });
// Six rows of 20 px with 10 px gaps: pitch 30, half a gap 5.
const rows = snapshot({ left: 0, cols: [40], rows: Array(6).fill(20), columnGap: 10, rowGap: 10 });

/** @type {[string, number, number, number, number, number][]} what, line, d, lo, hi, want */
const COLUMN = [
  ['inside a track: short of the half point, it stays', 5, 10, 1, 25, 5],
  ['just short of the half point forward', 5, 29, 1, 25, 5],
  ['at the half point forward: gap plus half the track', 5, 30, 1, 25, 6],
  ['two tracks forward', 5, 100, 1, 25, 7],
  ['at the half point backward', 5, -30, 1, 25, 4],
  ['just short of the half point backward', 5, -29, 1, 25, 5],
  ['outer first track: one pixel narrower, 25.5 steps', 1, 25.5, 1, 25, 2],
  ['outer first track: 25 does not step', 1, 25, 1, 25, 1],
  ['outer last track backward: 25.5 steps', 25, -25.5, 1, 25, 24],
  ['outer last track backward: 25 does not step', 25, -25, 1, 25, 25],
  ['clamped by hi', 5, 1000, 1, 8, 8],
  ['clamped by lo', 5, -1000, 3, 25, 3],
  ['clamped by the grid edge', 5, 5000, 1, 25, 25],
];

/** @type {[string, number, number, number][]} what, line, d, want */
const ROW = [
  ['forward one row', 3, 40, 4],
  ['forward three rows', 3, 100, 6],
  ['backward one row', 5, -40, 4],
  ['backward three rows', 5, -100, 2],
  ['under half a gap forward stays', 3, 4, 3],
  ['under half a gap backward stays', 3, -4, 3],
  ['past the last row', 7, 65, 9],
];

for (const [what, line, d, lo, hi, want] of COLUMN)
  test(`snapColumn: ${what}`, () => assert.equal(snapColumn(cols, line, d, lo, hi), want));
for (const [what, line, d, want] of ROW)
  test(`snapRow: ${what}`, () => assert.equal(snapRow(rows, line, d), want));

// The broken twin: snapColumn with the half-width rule removed (a line steps as soon as the edge clears the gap).
function brokenSnapColumn(m, line, d, lo, hi) {
  const n = m.colStart.length;
  const at = (l) => (l <= n ? m.colStart[l - 1] : m.colEnd[n - 1] + m.cg);
  const p = at(line) + d;
  let l = line;
  while (l < hi && p >= at(l) + m.cg) l++;
  while (l > lo && p <= at(l) - m.cg) l--;
  return l;
}

test('the broken twin fails the column cases', () => {
  const missed = COLUMN.filter(([, line, d, lo, hi, want]) => brokenSnapColumn(cols, line, d, lo, hi) !== want);
  assert.ok(missed.length >= 1, 'a snap without the half-width rule passed every case');
  assert.ok(missed.some(([what]) => what.startsWith('at the half point forward')));
});
