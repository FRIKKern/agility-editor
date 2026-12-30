// A grid and its track lists are read as own data: no prototype, getter or trap decides a track, an edge or a gap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot as snapshotOf } from './snapshot.js';
import { snapRow } from './snap.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} grid */
const snapshot = (grid) => snapshotOf(/** @type {any} */ (grid));

test('a gap after the last column is never added, so it cannot overflow the edges', () => {
  const max = Number.MAX_VALUE;
  const m = snapshot({ left: 0, cols: [max], rows: [20], columnGap: max });
  assert.deepEqual(m.cols, [max]);
  assert.deepEqual(m.colStart, [0]);
  assert.deepEqual(m.colEnd, [max]);
  const two = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: 10 });
  assert.deepEqual(two.colStart, [0, 50]);
  assert.deepEqual(two.colEnd, [40, 90]);
});

test('a negative track or gap is not measured, and the row step is never 0 or below', () => {
  const m = snapshot({ left: 0, cols: [-10, 0], rows: [0] });
  assert.deepEqual(m.cols, []);
  assert.deepEqual(m.colEnd, []);
  assert.deepEqual(m.rows, [0]);
  assert.equal(m.pitch, Infinity);
  assert.equal(snapRow(m, 1, 1), 1);
  assert.equal(snapRow(m, 1, 0), 1);
  const gaps = snapshot({ left: 0, cols: [0, 40], rows: [10, 10], columnGap: -5, rowGap: -10 });
  assert.equal(gaps.cg, 0);
  assert.equal(gaps.rg, 0);
  assert.deepEqual(gaps.colStart, [0, 0]);
  assert.deepEqual(gaps.colEnd, [0, 40]);
  assert.equal(gaps.pitch, 10);
  assert.equal(snapRow(gaps, 1, 25), 4);
  assert.equal(snapshot({ left: 0, cols: [40], rows: [5], rowGap: -0 }).pitch, 5);
});
