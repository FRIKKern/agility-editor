import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { startMove, updateMove } from '../core/gesture/move.js';
import { snapRow } from '../geometry/snap.js';
import { measureGrid } from './grid-measure.js';

const DOWN = { shift: false, alt: false };
/** A canvas of ten columns whose rows are `rows` px tall, 10 px apart. @param {number[]} rows */
function measured(rows) {
  const style = { gridTemplateColumns: '30px '.repeat(10), gridTemplateRows: rows.map((row) => `${row}px`).join(' '),
    borderLeftWidth: '0px', borderTopWidth: '0px', columnGap: '10px', rowGap: '10px' };
  return measureGrid(/** @type {never} */ ({ dataset: { cols: '10' },
    ownerDocument: { defaultView: { getComputedStyle: () => style } } }));
}
/** The row a block of one row lands in, carried `dy` px from row `row`. */
function lands(/** @type {number[]} */ rows, /** @type {number} */ row, /** @type {number} */ dy) {
  const section = { id: 's', layout: { frames: { wide: { cols: 10, ref: true,
    places: { b: { area: [row, 1, row + 1, 4] } } } } } };
  const m = measured(rows), state = startMove(section, 'wide', 'b', { x: 50, y: 500 }, m.grid);
  return updateMove(state, m.steps(state, { x: 50, y: 500 + dy, ...DOWN })).target[0];
}

test('rows that are equally tall are counted as before, to the pixel', () => {
  const m = measured(Array(8).fill(30));
  for (const row of [1, 3, 8]) for (let dy = -400; dy <= 400; dy += 1) {
    const state = { x0: 5, y0: 100, orig: [row, 1, row + 1, 4] };
    equal(m.steps(state, { x: 5, y: 100 + dy, ...DOWN }).y, 100 + dy, `${row} ${dy}`);
    equal(lands(Array(8).fill(30), row, dy), Math.max(1, snapRow(m.grid, row, dy)), `${row} ${dy}`);
  }
});

test('a tall row is one row, passed at its middle', () => {
  const rows = [30, 300, 30, 30];
  equal(lands(rows, 1, 40), 2, 'its top is level with the tall row');
  equal(lands(rows, 1, 40 + 150), 2);
  equal(lands(rows, 1, 40 + 200), 3);
  equal(lands(rows, 1, 40 + 310), 3, 'just under the tall row');
  equal(lands(rows, 3, -310), 2, 'up beside it');
  equal(lands(rows, 3, -350), 1, 'up past it');
  equal(lands(rows, 2, 310), 3, 'the tall one itself, one row down');
  equal(lands(rows, 2, 100), 2);
  equal(lands(rows, 4, -2000), 1, 'the page has a top');
  equal(lands(rows, 1, 390 + 40 * 3), 7, 'and goes on below, by low rows');
});

test('Shift keeps the axis the pointer itself moved most along', () => {
  const m = measured([30, 300, 30]), state = { x0: 0, y0: 0, orig: [2, 1, 3, 4] };
  deepEqual(m.steps(state, { x: 60, y: 90, shift: true, alt: false }).x, 0, 'mostly down, though not a whole row');
  equal(m.steps(state, { x: 90, y: 60, shift: true, alt: true }).y, 0);
});
