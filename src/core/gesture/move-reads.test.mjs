// startMove, updateMove, endMove and dragAxis read their input as own data: no prototype, getter or throwing proxy
// supplies a value, each (object, key) is read once per call even when objects are shared, and built-ins replaced
// after load change nothing. Grid as in move.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMove } from './move.js';
import { snapshot } from '../../geometry/snapshot.js';

const define = Object.defineProperty, isArray = Array.isArray;
const isNaN = Number.isNaN;
const m = snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 3, 4, 5] } } }, compact: { cols: 8 } } },
});
const derived = () => ({ b1: { area: [1, 1, 3, 9] } });

test('a hidden compact frame is no frame: the implied one takes the derived boxes, as frameAt does', () => {
  const s = section();
  delete s.layout.frames.compact;
  define(s.layout.frames, 'compact', { value: {} });
  assert.deepEqual(startMove(s, 'compact', 'b1', { x: 10, y: 10 }, m, { derived: derived() }).orig, [1, 1, 3, 9]);
});
