// One reader per call: a callable is never read, each descriptor is asked once, a list is read in index order, a
// huge or lying list stops within the call's own budget, and a failure is remembered. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot as snapshotOf } from './snapshot.js';
import { MAX_STEPS } from './snapshot-read.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} grid */
const snapshot = (grid) => snapshotOf(/** @type {never} */ (grid));

const EMPTY = { cols: [], rows: [], cg: 0, rg: 0, colStart: [], colEnd: [], rowMin: Infinity, pitch: Infinity };

test('a list too long for the budget reads as no grid, and the next call measures normally', () => {
  // Its keys, items, copy and two edges per column cost more than MAX_STEPS.
  const huge = new Array(Math.ceil(MAX_STEPS / 4) + 1).fill(1);
  const started = Date.now();
  assert.deepEqual(snapshot({ left: 0, cols: huge, rows: [20], columnGap: 3, rowGap: 2 }), EMPTY);
  assert.ok(Date.now() - started < 20000);
  const m = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: 10, rowGap: 2 });
  assert.deepEqual(m.colStart, [0, 50]);
  assert.equal(m.pitch, 22);
});
