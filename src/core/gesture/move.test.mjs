// A block drag on a synthetic grid (8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch): the target lands where
// the snap rules say, Shift keeps one axis, a drop on the start makes no op, and the grab offset never moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMove, updateMove, endMove } from './move.js';
import { snapColumn, snapRow } from '../../geometry/snap.js';
import { snapshot } from '../../geometry/snapshot.js';
import { applyOp } from '../../ops/place.js';
import { validateSection } from '../../model/place.js';

const m = snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 3, 4, 5] } } }, compact: { cols: 8 } } },
});
// b1 draws at x 240, y 50; the press holds it 60 px in and 30 px down.
const press = () => startMove(section(), 'wide', 'b1', { x: 300, y: 80 }, m);
const to = (x, y, shift = false) => updateMove(press(), { x, y, shift });

test('a drag across two tracks lands where snap says, and the drop is one place op', () => {
  const s = to(540, 80);
  assert.equal(s.target[1], snapColumn(m, 5, 240, 3, 9) - 2);
  assert.deepEqual(s.target, [2, 5, 4, 7]);
  // The right edge leads going right: it steps once past the middle of the next track plus the gap, not before.
  assert.equal(to(369, 80).target[1], 3);
  assert.equal(to(370, 80).target[1], 4);
  assert.equal(to(300, 134).target[0], snapRow(m, 2, 54));
  assert.equal(to(300, 109).target[0], 2);
  const op = endMove(s);
  assert.deepEqual(op, { op: 'place', section: 's1', frame: 'wide', id: 'b1', area: [2, 5, 4, 7] });
  const next = applyOp(section(), op).section;
  assert.deepEqual(next.layout.frames.wide.places.b1.area, [2, 5, 4, 7]);
  assert.deepEqual(validateSection(next), []);
});

test('Shift keeps the axis the pointer moved most along', () => {
  const sideways = to(540, 110, true);
  assert.deepEqual([sideways.axis, sideways.target, sideways.ghost.y], ['rows', [2, 5, 4, 7], 50]);
  const down = to(400, 240, true);
  assert.deepEqual([down.axis, down.target, down.ghost.x], ['cols', [5, 3, 7, 5], 240]);
  assert.deepEqual(to(400, 240).target, [5, 4, 7, 6]);
});

test('a drop on the start area makes no op', () => {
  assert.equal(endMove(press()), null);
  assert.equal(endMove(updateMove(to(540, 80), { x: 320, y: 90 })), null);
});

test('the grab offset stays the same over the whole drag (GRAB-1)', () => {
  let s = press();
  for (const [x, y] of [[310, 90], [404.5, 131], [777, 301], [20, -15], [300, 80]]) {
    s = updateMove(s, { x, y });
    assert.deepEqual([x - s.ghost.x, y - s.ghost.y], [60, 30]);
    assert.deepEqual([s.ghost.width, s.ghost.height], [220, 90]);
  }
});

test('a move in a derived frame carries its boxes, so the drop pins it', () => {
  const derived = { b1: { area: [1, 1, 3, 9] } };
  const s = updateMove(startMove(section(), 'compact', 'b1', { x: 10, y: 10 }, m, { derived }), { x: 10, y: 110 });
  const op = endMove(s);
  assert.deepEqual([op.area, op.derived], [[3, 1, 5, 9], derived]);
  assert.deepEqual(applyOp(section(), op).section.layout.frames.compact.places.b1.area, [3, 1, 5, 9]);
});
