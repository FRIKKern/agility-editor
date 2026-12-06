// A handle pull on a synthetic grid (8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch): the pulled edge snaps,
// the far edge stays, Alt mirrors it, and a pull back to the start makes no op.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startResize, updateResize, endResize } from './resize.js';
import { snapColumn, snapRow } from '../../geometry/snap.js';
import { snapshot } from '../../geometry/snapshot.js';

const m = snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 3, 4, 6] } } } } },
});
// b1 draws from x 240 to 580, y 50 to 140; each pull starts on the pulled edge.
/** @param {string} dir @param {number} x @param {number} y @param {{ alt?: boolean }} [keys] */
const pull = (dir, x, y, keys = {}) => {
  const at = { x: dir.includes('w') ? 240 : 580, y: dir.includes('n') ? 50 : 140 };
  return updateResize(startResize(section(), 'wide', 'b1', dir, at, m), { x: at.x + x, y: at.y + y, ...keys });
};

test('a pull from the left edge keeps the right edge, on the target and on the ghost', () => {
  for (const [dx, c0] of [[-240, 1], [-130, 2], [69, 3], [130, 4], [400, 5]]) {
    const s = pull('w', dx, 0);
    assert.equal(s.target[1], snapColumn(m, 3, dx, 1, 5));
    assert.deepEqual(s.target, [2, c0, 4, 6], `dx ${dx}`);
    assert.equal(s.ghost.x + s.ghost.width, 580);
  }
});

test('a pull from the right edge keeps the left edge, and a pull down steps rows as snapRow says', () => {
  const e = pull('e', 240, 0);
  assert.deepEqual([e.target, e.ghost.x], [[2, 3, 4, snapColumn(m, 6, 240, 4, 9)], 240]);
  assert.equal(e.target[3], 8);
  const s = pull('s', 0, 54);
  assert.deepEqual([s.target, s.ghost.y, s.ghost.height], [[2, 3, snapRow(m, 4, 54), 6], 50, 144]);
});

test('Alt mirrors the pull about the centre', () => {
  assert.deepEqual(pull('e', 130, 0, { alt: true }).target, [2, 2, 4, 7]);
});

test('a pull back to the start makes no op; a pull that lands makes one place op', () => {
  const start = startResize(section(), 'wide', 'b1', 'e', { x: 580, y: 100 }, m);
  assert.equal(endResize(start), null);
  assert.equal(endResize(updateResize(updateResize(start, { x: 900, y: 100 }), { x: 590, y: 100 })), null);
  assert.deepEqual(endResize(pull('w', 130, 0)), { op: 'place', section: 's1', frame: 'wide', id: 'b1',
    area: [2, 4, 4, 6] });
});
