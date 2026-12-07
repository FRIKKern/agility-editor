import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaToRect, gridSnapshot, selectFrame } from './breakpoints.js';
import { alignBlocks, computeSmartGuides, snapToBaselineGrid } from './flow-align.js';

const block = (id, top, left, bottom, right) => Object.freeze({
  id, area: Object.freeze(/** @type {const} */ ([top, left, bottom, right])),
});
const bounds = Object.freeze(/** @type {const} */ ([2, 3, 20, 24]));
const a = block('a', 2, 3, 5, 7);
const b = block('b', 8, 8, 12, 11);
const c = block('c', 5, 14, 11, 20);
const selected = Object.freeze([c, a, b]);

/** @type {[import('./flow-align.js').AlignMode, 0 | 1, number[]][]} */
const alignments = [
  ['left', 1, [3, 3, 3]],
  ['center', 1, [9, 10, 8]],
  ['right', 1, [16, 17, 14]],
  ['top', 0, [2, 2, 2]],
  ['middle', 0, [5, 5, 4]],
  ['bottom', 0, [9, 8, 6]],
];

for (const [mode, axis, starts] of alignments) {
  test(`align ${mode} is independent of input order and preserves sizes and cross-axis positions`, () => {
    const plan = alignBlocks(selected, mode, bounds);
    assert.ok(plan.ok);
    assert.deepEqual(alignBlocks([b, c, a], mode, bounds), plan);
    assert.deepEqual(Object.keys(plan.places), ['a', 'b', 'c']);
    for (const [i, { id, area }] of [a, b, c].entries()) {
      const expected = [...area];
      expected[axis] = starts[i];
      expected[axis + 2] = starts[i] + area[axis + 2] - area[axis];
      assert.deepEqual(plan.places[id].area, expected);
      assert.notStrictEqual(plan.places[id].area, area);
    }
  });
}

test('align clamps both axes before finding the common line', () => {
  const left = block('left', -4, -2, -1, 3);
  const right = block('right', 19, 24, 23, 32);
  assert.deepEqual(alignBlocks([right, left], 'right', bounds), {
    ok: true, gap: 0, places: { left: { area: [2, 19, 5, 24] }, right: { area: [16, 16, 20, 24] } },
  });
  assert.deepEqual(alignBlocks([right, left], 'top', bounds), {
    ok: true, gap: 0, places: { left: { area: [2, 3, 5, 8] }, right: { area: [2, 16, 6, 24] } },
  });
});

test('alignment handles empty selections and prototype-like ids', () => {
  assert.deepEqual(alignBlocks([], 'middle', bounds), { ok: true, gap: 0, places: {} });
  const special = block('__proto__', 1, 2, 4, 5);
  const plan = alignBlocks([special], 'center', bounds);
  assert.ok(plan.ok);
  assert.ok(Object.hasOwn(plan.places, special.id));
  assert.deepEqual(plan.places[special.id].area, [2, 3, 5, 6]);
  plan.places[special.id].area[0] = 10;
  assert.deepEqual(special.area, [1, 2, 4, 5]);
});

test('alignment fails atomically for invalid bounds, modes or selections', () => {
  assert.deepEqual(alignBlocks([a], 'left', [0, 3, 20, 24]), { ok: false, reason: 'invalid-bounds' });
  assert.deepEqual(alignBlocks([a], 'left', [2, 3, 2, 24]), { ok: false, reason: 'invalid-bounds' });
  assert.deepEqual(alignBlocks([a], /** @type {any} */ ('__proto__'), bounds), {
    ok: false, reason: 'invalid-mode',
  });
  for (const bad of [block('bad', 1.5, 3, 4, 6), block('bad', 1, 3, 4, Infinity), block('', 1, 3, 4, 6)]) {
    assert.deepEqual(alignBlocks([a, bad], 'center', bounds), { ok: false, reason: 'invalid-rects' });
  }
  assert.deepEqual(alignBlocks([a, a], 'bottom', bounds), { ok: false, reason: 'duplicate-id' });
  assert.deepEqual(alignBlocks([a, block('large', 2, 3, 21, 25)], 'left', bounds), {
    ok: false, reason: 'block-too-large',
  });
});

const first = block('first', 0, 0, 2, 3);
const inner = block('inner', 4, 5, 7, 7);
const last = block('last', 18, 22, 21, 26);
const distribute = Object.freeze([last, first, inner]);

test('horizontal distribution clamps anchors and balances whole-cell gutter remainders', () => {
  const plan = alignBlocks(distribute, 'distribute-horizontal', bounds);
  assert.deepEqual(plan, {
    ok: true, gap: 6, places: { first: { area: [2, 3, 4, 6] },
      inner: { area: [4, 12, 7, 14] }, last: { area: [17, 20, 20, 24] } },
  });
  assert.deepEqual(alignBlocks([inner, first, last], 'distribute-horizontal', bounds), plan);
  assert.deepEqual(alignBlocks(distribute, 'distribute-horizontal', [2, 3, 20, 23]), {
    ok: true, gap: 5.5, places: { first: { area: [2, 3, 4, 6] },
      inner: { area: [4, 12, 7, 14] }, last: { area: [17, 19, 20, 23] } },
  });
});

test('vertical distribution preserves widths and rejects an anchor span too short for the selection', () => {
  const plan = alignBlocks(distribute, 'distribute-vertical', bounds);
  assert.deepEqual(plan, {
    ok: true, gap: 5, places: { first: { area: [2, 3, 4, 6] },
      inner: { area: [9, 5, 12, 7] }, last: { area: [17, 20, 20, 24] } },
  });
  assert.deepEqual(alignBlocks([first, inner, last], 'distribute-vertical', [2, 3, 9, 24]), {
    ok: false, reason: 'insufficient-anchor-space',
  });
});

test('baseline grid snaps position and height independently and accepts a fractional step and shifted origin', () => {
  const box = Object.freeze({ y: 5, height: 9.375 });
  const grid = Object.freeze({ step: 3.75, origin: 0.5 });
  const snapped = snapToBaselineGrid(box, grid);
  assert.deepEqual(snapped, { y: 4.25, height: 11.25 });
  assert.deepEqual(snapToBaselineGrid(snapped, grid), snapped);
  assert.deepEqual(snapToBaselineGrid({ y: 11.9, height: 16.1 }, { step: 4 }), { y: 12, height: 16 });
});

test('baseline grid gives short boxes one step and rounds signed midpoint ties upward', () => {
  assert.deepEqual(snapToBaselineGrid({ y: -6, height: 0.25 }, { step: 4 }), { y: -4, height: 4 });
  assert.deepEqual(snapToBaselineGrid({ y: -1, height: 6 }, { step: 4 }), { y: 0, height: 8 });
  assert.deepEqual(snapToBaselineGrid({ y: 1, height: 6 }, { step: 4, origin: -1 }), { y: 3, height: 8 });
});

test('baseline grid rejects invalid numeric inputs and overflow', () => {
  for (const value of [NaN, Infinity, -Infinity, /** @type {any} */ ('4')]) {
    assert.throws(() => snapToBaselineGrid({ y: value, height: 4 }, { step: 4 }), RangeError);
    assert.throws(() => snapToBaselineGrid({ y: 0, height: value }, { step: 4 }), RangeError);
    assert.throws(() => snapToBaselineGrid({ y: 0, height: 4 }, { step: value }), RangeError);
    assert.throws(() => snapToBaselineGrid({ y: 0, height: 4 }, { step: 4, origin: value }), RangeError);
  }
  for (const value of [0, -1]) {
    assert.throws(() => snapToBaselineGrid({ y: 0, height: value }, { step: 4 }), RangeError);
    assert.throws(() => snapToBaselineGrid({ y: 0, height: 4 }, { step: value }), RangeError);
  }
  const max = Number.MAX_VALUE;
  assert.throws(() => snapToBaselineGrid({ y: max, height: 1 }, { step: 1, origin: -max }), RangeError);
  assert.throws(() => snapToBaselineGrid({ y: 0, height: max }, { step: max * 0.6 }), RangeError);
});

for (const width of [360, 1192]) {
  const frame = selectFrame(width);
  test(`smart guides use painted coordinates and pixel tolerance on the ${frame} frame`, () => {
    const cols = frame === 'compact' ? 8 : 24;
    const grid = gridSnapshot({
      width, cols, left: 8.25, top: 16.75, columnGap: 8, rowGap: 3.5, rowHeight: 24.5,
    });
    Object.freeze(grid.colStart);
    Object.freeze(grid.colEnd);
    Object.freeze(grid);
    const sibling = frame === 'compact' ? block('peer', 2, 2, 4, 5) : block('peer', 3, 7, 5, 10);
    const { x, y, width: w, height: h } = areaToRect(grid, [...sibling.area]);
    const moving = Object.freeze({ id: 'moving', x: x + 2.25, y: y - 3, width: w, height: h });
    const siblings = Object.freeze([
      block('moving', ...sibling.area), block('outside', 1, cols, 2, cols + 2), sibling,
    ]);
    const guides = computeSmartGuides(moving, siblings, grid, Object.freeze({ tolerance: 3 }));
    assert.deepEqual(guides.delta, { x: -2.25, y: 3 });
    assert.deepEqual(guides.guides.map(({ movingEdge }) => movingEdge), ['left', 'cx', 'right', 'top', 'cy', 'bottom']);
    assert.ok(guides.guides.every(({ siblingId, movingEdge, siblingEdge }) =>
      siblingId === 'peer' && movingEdge === siblingEdge));
    assert.deepEqual(guides.guides[0], {
      axis: 'cols', at: x, from: y - 3, to: y + h, delta: -2.25,
      movingEdge: 'left', siblingEdge: 'left', siblingId: 'peer',
    });
    assert.deepEqual(computeSmartGuides(moving, siblings, grid, { tolerance: 2.5 }).delta, { x: -2.25, y: 0 });
    assert.deepEqual(computeSmartGuides(moving, siblings, grid), guides);
  });
}

test('smart guides break ties consistently when siblings change order', () => {
  const grid = gridSnapshot({ width: 80, cols: 8, rowHeight: 10 });
  const moving = { id: 'moving', x: 25, y: 20, width: 20, height: 10 };
  const left = block('left', 6, 3, 7, 5);
  const peer = block('A', 6, 3, 7, 5);
  const right = block('right', 7, 4, 8, 6);
  const options = { tolerance: 5 };
  const result = computeSmartGuides(moving, [left, peer, right], grid, options);
  assert.deepEqual(result.delta, { x: -5, y: 0 });
  assert.deepEqual(result.guides.slice(0, 2).map(({ siblingId }) => siblingId), ['A', 'left']);
  assert.deepEqual(computeSmartGuides(moving, [right, peer, left], grid, options), result);
});

test('smart guides accept exact contacts and ignore invalid rectangles and tolerances', () => {
  const grid = gridSnapshot({ width: 80, cols: 8, rowHeight: 10 });
  const moving = { id: 'moving', x: 0, y: 0, width: 10, height: 10 };
  const adjacent = block('adjacent', 2, 2, 3, 3);
  const siblings = [block('invalid', 0, 1, 2, 2), block('nan', 1, NaN, 2, 2), adjacent];
  const exact = computeSmartGuides(moving, siblings, grid, { tolerance: 0 });
  assert.deepEqual(exact.delta, { x: 0, y: 0 });
  assert.deepEqual(exact.guides.map(({ movingEdge, siblingEdge }) => [movingEdge, siblingEdge]), [
    ['right', 'left'], ['bottom', 'top'],
  ]);
  const empty = { guides: [], delta: { x: 0, y: 0 } };
  assert.deepEqual(computeSmartGuides({ ...moving, x: NaN }, siblings, grid), empty);
  for (const tolerance of [NaN, Infinity, -1]) {
    assert.deepEqual(computeSmartGuides(moving, siblings, grid, { tolerance }), empty);
  }
});
