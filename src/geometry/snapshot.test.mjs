import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from './snapshot.js';

test('snapshot lays columns from the left edge, one gap apart', () => {
  const m = snapshot({ left: 100, cols: [40, 40, 40], rows: [30, 20, 40], columnGap: 10, rowGap: 8 });
  assert.deepEqual(m.colStart, [100, 150, 200]);
  assert.deepEqual(m.colEnd, [140, 190, 240]);
  assert.equal(m.cg, 10);
  assert.equal(m.rg, 8);
});

test('snapshot pitch is the smallest row plus the row gap', () => {
  const m = snapshot({ left: 0, cols: [40], rows: [30, 20, 40], columnGap: 10, rowGap: 8 });
  assert.equal(m.rowMin, 20);
  assert.equal(m.pitch, 28);
});

test('snapshot reads a missing or unreadable gap as zero', () => {
  const m = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: undefined, rowGap: NaN });
  assert.equal(m.cg, 0);
  assert.equal(m.rg, 0);
  assert.deepEqual(m.colStart, [0, 40]);
  assert.equal(m.pitch, 20);
});

test('snapshot keeps uneven tracks as given', () => {
  const m = snapshot({ left: 5, cols: [20, 60, 30], rows: [10], columnGap: 4, rowGap: 2 });
  assert.deepEqual(m.cols, [20, 60, 30]);
  assert.deepEqual(m.colStart, [5, 29, 93]);
  assert.deepEqual(m.colEnd, [25, 89, 123]);
});
