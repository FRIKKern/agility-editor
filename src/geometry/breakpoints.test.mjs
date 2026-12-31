import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BREAKPOINT_WIDTHS, areaToRect, gridSnapshot, rectToArea, selectFrame } from './breakpoints.js';
import { snapshot } from './snapshot.js';

/** @typedef {import('../model/types.js').Area} Area */

const widths = [360, 768, 1024, 1280, 1440];

test('the five canonical widths select compact below 768 px and wide from 768 px', () => {
  assert.deepEqual(BREAKPOINT_WIDTHS, widths);
  assert.deepEqual(widths.map((width) => selectFrame(width)), ['compact', 'wide', 'wide', 'wide', 'wide']);
  assert.equal(selectFrame(767.99), 'compact');
});

test('a pinned frame beats the width and an explicit override beats the pin', () => {
  assert.equal(selectFrame(360, { pin: 'wide' }), 'wide');
  assert.equal(selectFrame(1440, { pin: 'compact' }), 'compact');
  assert.equal(selectFrame(1440, { override: 'compact' }), 'compact');
  assert.equal(selectFrame(360, { pin: 'compact', override: 'wide' }), 'wide');
});

for (const width of widths) {
  test(`CSS Grid edges and pixel round trips at ${width} px`, () => {
    const cols = selectFrame(width) === 'compact' ? 8 : 24;
    const left = 10.375, top = 16.625, columnGap = 7.3125, rowGap = 5.625, rowHeight = 23.375;
    const grid = gridSnapshot({ width, cols, left, top, columnGap, rowGap, rowHeight });
    const colWidth = (width - (cols - 1) * columnGap) / cols;
    const rowPitch = rowHeight + rowGap;
    for (let c0 = 1; c0 <= cols; c0++) {
      for (let c1 = c0 + 1; c1 <= cols + 1; c1++) {
        for (const [r0, r1] of [[1, 2], [2, 6], [11, 12]]) {
          /** @type {Area} */
          const area = [r0, c0, r1, c1];
          const edges = [
            left + (c0 - 1) * (colWidth + columnGap), top + (r0 - 1) * rowPitch,
            left + (c1 - 1) * (colWidth + columnGap) - columnGap, top + (r1 - 1) * rowPitch - rowGap,
          ];
          const rect = areaToRect(grid, area);
          const actual = [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height];
          for (const [index, edge] of actual.entries()) {
            assert.ok(Math.abs(edge - edges[index]) < 1e-8, `area ${area}, edge ${index}: ${edge}`);
          }

          const [x, y, right, bottom] = edges.map(Math.round);
          const result = rectToArea(grid, { x, y, width: right - x, height: bottom - y });
          assert.deepEqual(result, area);
          assert.deepEqual(rectToArea(grid, rect, area), area);
          const snapped = areaToRect(grid, result);
          for (const [a, b] of [[snapped.x, x], [snapped.y, y],
            [snapped.x + snapped.width, right], [snapped.y + snapped.height, bottom]]) {
            assert.ok(Math.abs(a - b) <= 1, `area ${area}: ${a} versus ${b}`);
          }
        }
      }
    }
  });
}

test('measured nonuniform columns keep their widths and rows normalize to the shortest row', () => {
  const measured = snapshot({ left: 13, cols: [38, 63.5, 20], rows: [46, 24, 37], columnGap: 6.5, rowGap: 4 });
  const grid = { ...measured, top: -9 };
  assert.deepEqual(areaToRect(grid, [2, 2, 4, 4]), { x: 57.5, y: 19, width: 90, height: 52 });
  for (const row of [1, 2, 3, 4]) {
    assert.equal(areaToRect(grid, [row, 2, row + 1, 3]).y, -9 + (row - 1) * 28);
    assert.equal(areaToRect(grid, [row, 2, row + 1, 3]).height, 24);
  }
});

const grid = () => gridSnapshot({
  left: 17.25, top: -6.5, width: 192.5, cols: 4, rowHeight: 20.25, columnGap: 10.5, rowGap: 7.5,
});

/** @type {[string, Area, 'left' | 'right', number, Area][]} */
const columnSteps = [
  ['forward through an inner track', [3, 2, 5, 3], 'right', 30.625, [3, 2, 5, 4]],
  ['backward through an inner track', [3, 2, 5, 4], 'right', -30.625, [3, 2, 5, 3]],
  ['forward through the first track', [3, 1, 5, 3], 'left', 25.875, [3, 2, 5, 3]],
  ['backward through the first track', [3, 2, 5, 3], 'left', -25.875, [3, 1, 5, 3]],
  ['forward through the last track', [3, 2, 5, 4], 'right', 25.875, [3, 2, 5, 5]],
  ['backward through the last track', [3, 2, 5, 5], 'right', -25.875, [3, 2, 5, 4]],
];

for (const [name, start, edge, threshold, target] of columnSteps) {
  test(`SNAP-2 steps ${name} at the threshold`, () => {
    const m = grid();
    const home = areaToRect(m, start);
    const pull = (d) => edge === 'left'
      ? { ...home, x: home.x + d, width: home.width - d }
      : { ...home, width: home.width + d };
    const step = Math.sign(threshold) / 256;
    assert.deepEqual(rectToArea(m, pull(threshold - step), start), start);
    assert.deepEqual(rectToArea(m, pull(threshold), start), target);
    assert.deepEqual(rectToArea(m, pull(threshold + step), start), target);
  });
}

test('ROW-2 moves at the signed half-pitch plus half-gap threshold and extends the grid', () => {
  const m = grid();
  /** @type {Area} */
  const start = [4, 2, 6, 4];
  const home = areaToRect(m, start);
  const move = (dy) => rectToArea(m, { ...home, y: home.y + dy }, start);
  assert.deepEqual(move(17.625 - 1 / 256), start);
  assert.deepEqual(move(-17.625 + 1 / 256), start);
  assert.deepEqual(move(17.625), [5, 2, 7, 4]);
  assert.deepEqual(move(-17.625), [3, 2, 5, 4]);
  assert.deepEqual(move(17.625 + 6 * 27.75), [11, 2, 13, 4]);
});

test('rectangles clamp to the grid sides and top and keep at least one track', () => {
  const m = grid();
  /** @type {Area} */
  const start = [2, 2, 4, 4];
  for (const reference of [undefined, start]) {
    assert.deepEqual(rectToArea(m, { x: -1000, y: -1000, width: 2000, height: 1990 }, reference),
      [1, 1, 37, 5]);
    assert.deepEqual(rectToArea(m, { x: 1000, y: -1000, width: 0, height: 0 }, reference), [1, 4, 2, 5]);
    assert.deepEqual(rectToArea(m, { x: -1000, y: -1000, width: 0, height: 0 }, reference), [1, 1, 2, 2]);
  }
});

test('CSS Grid preserves its gaps when the content width leaves zero room for tracks', () => {
  const m = gridSnapshot({ width: 5, cols: 3, rowHeight: 12, columnGap: 4 });
  const rect = areaToRect(m, [1, 1, 2, 4]);
  assert.deepEqual(rect, { x: 0, y: 0, width: 8, height: 12 });
  assert.deepEqual(rectToArea(m, rect), [1, 1, 2, 4]);
});

test('a resize that runs out of room stops one track from the stationary edge', () => {
  const m = grid();
  /** @type {Area} */
  const start = [2, 2, 5, 4];
  const home = areaToRect(m, start);
  assert.deepEqual(rectToArea(m, { ...home, x: home.x + home.width, width: 0 }, start), [2, 3, 5, 4]);
  assert.deepEqual(rectToArea(m, { ...home, y: home.y + home.height, height: 0 }, start), [4, 2, 5, 4]);
  assert.deepEqual(rectToArea(m, { ...home, width: 0 }, start), [2, 2, 5, 3]);
  assert.deepEqual(rectToArea(m, { ...home, height: 0 }, start), [2, 2, 3, 4]);
});
