import { deepEqual, fail, notStrictEqual, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { areaToRect, gridSnapshot, selectFrame } from './breakpoints.js';
import { alignBlocks, computeSmartGuides as smartGuides, snapToBaselineGrid as snapBaseline } from './flow-align.js';

const block = (id, top, left, bottom, right) => Object.freeze({
  id, area: Object.freeze(/** @type {const} */ ([top, left, bottom, right])),
});
const bounds = Object.freeze(/** @type {const} */ ([2, 3, 20, 24]));
const a = block('a', 2, 3, 5, 7);
const b = block('b', 8, 8, 12, 11);
const c = block('c', 5, 14, 11, 20);
const selected = Object.freeze([c, a, b]);
const align = (boxes, mode) => alignBlocks(boxes, mode, bounds);
const failure = (reason) => ({ ok: false, reason });
const empty = { guides: [], delta: { x: 0, y: 0 } };
const placed = (gap, areas) => ({
  ok: true, gap, places: Object.fromEntries(Object.entries(areas).map(([id, area]) => [id, { area }])),
});

const alignments = /** @type {const} */ ([
  ['left', 1, [3, 3, 3]],
  ['center', 1, [9, 10, 8]],
  ['right', 1, [16, 17, 14]],
  ['top', 0, [2, 2, 2]],
  ['middle', 0, [5, 5, 4]],
  ['bottom', 0, [9, 8, 6]],
]);

for (const [mode, axis, starts] of alignments) {
  test(`align ${mode} preserves sizes and cross-axis positions regardless of order`, () => {
    const plan = align(selected, mode);
    ok(plan.ok);
    deepEqual(align([b, c, a], mode), plan);
    deepEqual(Object.keys(plan.places), ['a', 'b', 'c']);
    for (const [i, { id, area }] of [a, b, c].entries()) {
      const expected = [...area];
      expected[axis] = starts[i];
      expected[axis + 2] = starts[i] + area[axis + 2] - area[axis];
      deepEqual(plan.places[id].area, expected);
      notStrictEqual(plan.places[id].area, area);
    }
  });
}

test('align clamps both axes before finding the common line', () => {
  const left = block('left', -4, -2, -1, 3);
  const right = block('right', 19, 24, 23, 32);
  deepEqual(align([right, left], 'right'), placed(0, { left: [2, 19, 5, 24], right: [16, 16, 20, 24] }));
  deepEqual(align([right, left], 'top'), placed(0, { left: [2, 3, 5, 8], right: [2, 16, 6, 24] }));
});

test('alignment handles empty selections and prototype-like ids', () => {
  deepEqual(align([], 'middle'), placed(0, {}));
  const special = block('__proto__', 1, 2, 4, 5);
  const plan = align([special], 'center');
  ok(plan.ok);
  ok(Object.hasOwn(plan.places, special.id));
  deepEqual(plan.places[special.id].area, [2, 3, 5, 6]);
});

test('alignment rejects invalid bounds, modes and selections', () => {
  for (const area of /** @type {const} */ ([[0, 3, 20, 24], [2, 3, 2, 24]])) {
    deepEqual(alignBlocks([a], 'left', area), failure('invalid-bounds'));
  }
  deepEqual(align([a], '__proto__'), failure('invalid-mode'));
  for (const bad of [block('bad', 1.5, 3, 4, 6), block('bad', 1, 3, 4, Infinity), block('', 1, 3, 4, 6)]) {
    deepEqual(align([a, bad], 'center'), failure('invalid-rects'));
  }
  deepEqual(align([a, a], 'bottom'), failure('duplicate-id'));
  deepEqual(align([block('large', 2, 3, 21, 25)], 'left'), failure('block-too-large'));
});

const first = block('first', 0, 0, 2, 3);
const inner = block('inner', 4, 5, 7, 7);
const last = block('last', 18, 22, 21, 26);
const distribute = Object.freeze([last, first, inner]);

test('horizontal distribution clamps anchors and balances gutters', () => {
  const plan = align(distribute, 'distribute-horizontal');
  deepEqual(plan, placed(6, { first: [2, 3, 4, 6], inner: [4, 12, 7, 14], last: [17, 20, 20, 24] }));
  deepEqual(align([inner, first, last], 'distribute-horizontal'), plan);
  const narrower = alignBlocks(distribute, 'distribute-horizontal', [2, 3, 20, 23]);
  deepEqual(narrower, placed(5.5, { first: [2, 3, 4, 6], inner: [4, 12, 7, 14], last: [17, 19, 20, 23] }));
});

test('vertical distribution preserves widths and requires space between anchors', () => {
  const plan = align(distribute, 'distribute-vertical');
  deepEqual(plan, placed(5, { first: [2, 3, 4, 6], inner: [9, 5, 12, 7], last: [17, 20, 20, 24] }));
  const cramped = alignBlocks([first, inner, last], 'distribute-vertical', [2, 3, 9, 24]);
  deepEqual(cramped, failure('insufficient-anchor-space'));
  ok(Object.isFrozen(cramped));
});

test('baseline grid snaps with a fractional step and shifted origin', () => {
  const box = Object.freeze({ y: 5, height: 9.375 });
  const grid = Object.freeze({ step: 3.75, origin: 0.5 });
  const snapped = snapBaseline(box, grid);
  deepEqual(snapped, { y: 4.25, height: 11.25 });
  deepEqual(snapBaseline(snapped, grid), snapped);
  deepEqual(snapBaseline({ y: 11.9, height: 16.1 }, { step: 4 }), { y: 12, height: 16 });
});

test('baseline snapping rounds ties upward and gives short boxes one step', () => {
  deepEqual(snapBaseline({ y: -6, height: 0.25 }, { step: 4 }), { y: -4, height: 4 });
  deepEqual(snapBaseline({ y: -1, height: 6 }, { step: 4 }), { y: 0, height: 8 });
  deepEqual(snapBaseline({ y: 1, height: 6 }, { step: 4, origin: -1 }), { y: 3, height: 8 });
});

const box = { y: 0, height: 4 }, baseline = { step: 4 };
const rejects = (box, grid) => throws(() => snapBaseline(box, grid), RangeError);

test('baseline grid rejects invalid numbers and overflow', () => {
  for (const value of [NaN, Infinity, -Infinity, /** @type {any} */ ('4')]) {
    rejects({ ...box, y: value }, baseline);
    rejects({ ...box, height: value }, baseline);
    rejects(box, { step: value });
    rejects(box, { ...baseline, origin: value });
  }
  for (const value of [0, -1]) {
    rejects({ ...box, height: value }, baseline);
    rejects(box, { step: value });
  }
  const max = Number.MAX_VALUE;
  rejects({ y: max, height: 1 }, { step: 1, origin: -max });
  rejects({ y: 0, height: max }, { step: max * 0.6 });
});

for (const width of [360, 1192]) {
  const frame = selectFrame(width);
  test(`smart guides use painted pixels on the ${frame} frame`, () => {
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
    const guides = smartGuides(moving, siblings, grid, Object.freeze({ tolerance: 3 }));
    deepEqual(guides.delta, { x: -2.25, y: 3 });
    deepEqual(guides.guides.map(({ movingEdge }) => movingEdge), ['left', 'cx', 'right', 'top', 'cy', 'bottom']);
    ok(guides.guides.every(({ siblingId, movingEdge, siblingEdge }) =>
      siblingId === 'peer' && movingEdge === siblingEdge));
    deepEqual(guides.guides[0], {
      axis: 'cols', at: x, from: y - 3, to: y + h, delta: -2.25,
      movingEdge: 'left', siblingEdge: 'left', siblingId: 'peer',
    });
    deepEqual(smartGuides(moving, siblings, grid, { tolerance: 2.5 }).delta, { x: -2.25, y: 0 });
    deepEqual(smartGuides(moving, siblings, grid), guides);
  });
}

test('smart guide ties are independent of sibling order', () => {
  const grid = gridSnapshot({ width: 80, cols: 8, rowHeight: 10 });
  const moving = { id: 'moving', x: 25, y: 20, width: 20, height: 10 };
  const left = block('left', 6, 3, 7, 5);
  const peer = block('A', 6, 3, 7, 5);
  const right = block('right', 7, 4, 8, 6);
  const options = { tolerance: 5 };
  const result = smartGuides(moving, [left, peer, right], grid, options);
  deepEqual(result.delta, { x: -5, y: 0 });
  deepEqual(result.guides.slice(0, 2).map(({ siblingId }) => siblingId), ['A', 'left']);
  deepEqual(smartGuides(moving, [right, peer, left], grid, options), result);
});

const grid = gridSnapshot({ width: 20, cols: 2, rowHeight: 10 });
const moving = { id: 'moving', x: 0, y: 0, width: 10, height: 10 };
const peer = block('peer', 2, 2, 3, 3);

test('smart guides accept exact contacts and ignore invalid inputs', () => {
  const siblings = [block('invalid', 0, 1, 2, 2), block('nan', 1, NaN, 2, 2), peer];
  const exact = smartGuides(moving, siblings, grid, { tolerance: 0 });
  deepEqual(exact.delta, { x: 0, y: 0 });
  deepEqual(exact.guides.map(({ movingEdge, siblingEdge }) => [movingEdge, siblingEdge]), [
    ['right', 'left'], ['bottom', 'top'],
  ]);
  deepEqual(smartGuides({ ...moving, x: NaN }, siblings, grid), empty);
  for (const tolerance of [NaN, Infinity, -1]) {
    deepEqual(smartGuides(moving, siblings, grid, { tolerance }), empty);
  }
});

const trap = () => fail('unexpected input hook');
const accessor = (value, key) => Object.defineProperty(value, key, { get: trap, set: trap });
/** @template {unknown[]} T @param {T} values */
const noIterator = (...values) => Object.assign(values, { [Symbol.iterator]: trap });
const sparse = (values, first) => Object.setPrototypeOf(values, { 0: first });
const record = (value) => Object.assign(Object.create(null), value);

test('alignment and distribution use only dense own data', () => {
  for (const mode of /** @type {const} */ (['left', 'distribute-horizontal', 'distribute-vertical'])) {
    const own = record({ id: 'a', area: noIterator(...a.area) });
    deepEqual(alignBlocks(noIterator(own), mode, noIterator(...bounds)), align([a], mode));
    for (const area of [sparse([, 3, 20, 24], 2), accessor([...bounds], 0)]) {
      deepEqual(alignBlocks([a], mode, area), failure('invalid-bounds'));
      deepEqual(align([{ id: 'a', area }], mode), failure('invalid-rects'));
    }
    for (const rects of [sparse(Array(1), a), accessor([a], 0), [accessor({ ...a }, 'id')],
      [accessor({ ...a }, 'area')], [Object.setPrototypeOf({ ...a }, {})]]) {
      deepEqual(align(rects, mode), failure('invalid-rects'));
    }
  }
  deepEqual(align([a], { [Symbol.toPrimitive]: trap, toString: trap }), failure('invalid-mode'));
});

test('baseline snapping requires own data on plain objects', () => {
  for (const bad of [null, undefined, 7, Object.create(box), accessor({ ...box }, 'height')]) {
    rejects(bad, baseline);
  }
  for (const bad of [null, undefined, 7, Object.create(baseline), accessor({ ...baseline }, 'origin')]) {
    rejects(box, bad);
  }
  deepEqual(snapBaseline(record(box), record(baseline)), box);
});

test('smart guides read own data and skip malformed siblings', () => {
  const guide = smartGuides(moving, [peer], grid);
  const own = record({ id: peer.id, area: noIterator(...peer.area) });
  const siblings = sparse([, own, accessor({ ...peer }, 'id'), Object.create(peer)], block('trap', 1, 1, 2, 2));
  accessor(accessor(siblings, 4), Symbol.iterator);
  deepEqual(smartGuides(record(moving), siblings, record(grid), record({})), guide);
  for (const options of [null, 7, Object.create({}), accessor({}, 'tolerance')]) {
    deepEqual(smartGuides(moving, [peer], grid, options), empty);
  }
  for (const bad of [null, Object.create(grid), accessor({ ...grid }, 'colEnd'),
    { ...grid, colStart: sparse([, 10], 0) }, { ...grid, colEnd: accessor([...grid.colEnd], 0) }]) {
    deepEqual(smartGuides(moving, [peer], bad), empty);
  }
  deepEqual(smartGuides(accessor({ ...moving }, 'x'), [peer], grid), empty);
});

test('geometry results are deeply frozen', () => {
  const frozen = (value) => {
    if (value && typeof value === 'object') {
      ok(Object.isFrozen(value));
      Object.values(value).forEach(frozen);
    }
  };
  frozen(align(distribute, 'left'));
  frozen(align(distribute, 'distribute-horizontal'));
  frozen(align([a, a], 'left'));
  frozen(snapBaseline(box, baseline));
  const result = smartGuides(moving, [peer], grid);
  ok(result.guides.length > 0);
  frozen(result);
  frozen(smartGuides(null, [], grid));
});
