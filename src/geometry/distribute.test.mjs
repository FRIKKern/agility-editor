import assert from 'node:assert/strict';
import test from 'node:test';
import { findSnapGuides, planEqualGapDistribution, planTidyPack } from './distribute.js';

const box = (id, top, left, bottom, right) => Object.freeze({
  id, area: Object.freeze(/** @type {const} */ ([top, left, bottom, right])),
});
const bounds = Object.freeze(/** @type {const} */ ([1, 1, 21, 21]));

function assertLayout(places, rects, limits, gap = 0) {
  assert.deepEqual(Object.keys(places).sort(), rects.map(({ id }) => id).sort());
  for (const [i, rect] of rects.entries()) {
    const area = places[rect.id].area;
    assert.ok(area.every(Number.isSafeInteger));
    assert.ok(area[0] >= limits[0] && area[1] >= limits[1] && area[2] <= limits[2] && area[3] <= limits[3]);
    assert.equal(area[2] - area[0], rect.area[2] - rect.area[0]);
    assert.equal(area[3] - area[1], rect.area[3] - rect.area[1]);
    assert.notEqual(area, rect.area);
    for (const other of rects.slice(0, i)) {
      const [top, left, bottom, right] = places[other.id].area;
      assert.ok(Math.max(top - area[2], left - area[3], area[0] - bottom, area[1] - right) >= gap);
    }
  }
}

test('horizontal distribution preserves anchor areas, block widths and cross-axis positions', () => {
  const a = box('a', 2, 2, 4, 4), b = box('b', 4, 4, 7, 7), c = box('c', 3, 15, 5, 17);
  const rects = Object.freeze([c, a, b]);
  const plan = planEqualGapDistribution(rects, 'cols', bounds);
  assert.deepEqual(plan, {
    ok: true, gap: 4,
    places: { a: { area: [2, 2, 4, 4] }, b: { area: [4, 8, 7, 11] }, c: { area: [3, 15, 5, 17] } },
  });
  if (plan.ok) assertLayout(plan.places, rects, bounds, 4);
  assert.deepEqual(planEqualGapDistribution([a, b, c], 'cols', bounds), plan);
});

test('vertical distribution balances remainder cells and clamps boxes into inset bounds', () => {
  const limits = Object.freeze(/** @type {const} */ ([2, 3, 16, 11]));
  const a = box('a', -1, 0, 1, 2), b = box('b', 2, 10, 3, 13);
  const c = box('c', 5, 4, 8, 7), d = box('d', 19, 8, 21, 10);
  const rects = Object.freeze([d, b, c, a]);
  const plan = planEqualGapDistribution(rects, 'rows', limits);
  assert.deepEqual(plan, {
    ok: true, gap: 2,
    places: { a: { area: [2, 3, 4, 5] }, b: { area: [6, 8, 7, 11] },
      c: { area: [9, 4, 12, 7] }, d: { area: [14, 8, 16, 10] } },
  });
  if (plan.ok) assertLayout(plan.places, rects, limits, 2);

  const uneven = planEqualGapDistribution(rects, 'rows', [2, 3, 17, 11]);
  assert.deepEqual(uneven, {
    ok: true, gap: 7 / 3,
    places: { a: { area: [2, 3, 4, 5] }, b: { area: [6, 8, 7, 11] },
      c: { area: [10, 4, 13, 7] }, d: { area: [15, 8, 17, 10] } },
  });
});

test('distribution keeps the far edge anchored even when interiors start farther along the axis', () => {
  const a = box('a', 1, 1, 2, 2), trailing = box('tail', 1, 5, 4, 19);
  const b = box('b', 1, 7, 2, 8), c = box('c', 2, 10, 4, 11);
  const plan = planEqualGapDistribution([trailing, c, a, b], 'cols', bounds);
  assert.deepEqual(plan, {
    ok: true, gap: 1 / 3,
    places: { a: { area: [1, 1, 2, 2] }, b: { area: [1, 2, 2, 3] },
      c: { area: [2, 4, 4, 5] }, tail: { area: [1, 5, 4, 19] } },
  });
});

test('zero, one and two selected blocks have no interior placements to distribute', () => {
  const a = box('a', 1, 1, 2, 3), b = box('b', 1, 8, 2, 9);
  assert.deepEqual(planEqualGapDistribution([], 'cols', bounds), { ok: true, places: {}, gap: 0 });
  assert.deepEqual(planEqualGapDistribution([a], 'cols', bounds), {
    ok: true, places: { a: { area: a.area } }, gap: 0,
  });
  assert.deepEqual(planEqualGapDistribution([b, a], 'cols', bounds), {
    ok: true, places: { a: { area: a.area }, b: { area: b.area } }, gap: 5,
  });
  assert.deepEqual(planEqualGapDistribution([a, box('b', 1, 2, 2, 5)], 'cols', bounds), {
    ok: false, reason: 'insufficient-anchor-space',
  });
});

test('distribution fits touching boxes and fails closed when the anchor span falls one cell short', () => {
  const a = box('a', 1, 1, 4, 3), b = box('b', 1, 2, 4, 5), c = box('c', 1, 6, 4, 8);
  const tight = planEqualGapDistribution([a, b, c], 'cols', bounds);
  assert.deepEqual(tight, {
    ok: true, gap: 0,
    places: { a: { area: a.area }, b: { area: [1, 3, 4, 6] }, c: { area: c.area } },
  });
  if (tight.ok) assertLayout(tight.places, [a, b, c], bounds);
  assert.deepEqual(planEqualGapDistribution([a, b, c], 'cols', [1, 1, 5, 7]), {
    ok: false, reason: 'insufficient-anchor-space',
  });
  assert.deepEqual(planEqualGapDistribution([c, box('outer', 1, 1, 5, 10)], 'cols', bounds), {
    ok: false, reason: 'insufficient-anchor-space',
  });
});

test('placement plans reject invalid geometry, duplicate ids and oversize boxes', () => {
  const a = box('a', 1, 1, 2, 3), oversized = box('big', 1, 1, 2, 22);
  for (const plan of [
    (rects, limits) => planEqualGapDistribution(rects, 'cols', limits),
    (rects, limits) => planTidyPack(rects, limits, 0),
  ]) {
    assert.deepEqual(plan([a], [0, 1, 2, 3]), { ok: false, reason: 'invalid-bounds' });
    assert.deepEqual(plan([a], [1, 1, 1, 3]), { ok: false, reason: 'invalid-bounds' });
    assert.deepEqual(plan([box('bad', 1, 1.5, 2, 3)], bounds), { ok: false, reason: 'invalid-rects' });
    assert.deepEqual(plan([a, a], bounds), { ok: false, reason: 'duplicate-id' });
    assert.deepEqual(plan([oversized], bounds), { ok: false, reason: 'block-too-large' });
  }
  assert.deepEqual(planEqualGapDistribution([a], null, bounds), { ok: false, reason: 'invalid-axis' });
});

test('snap guides expose edge and centre segments with inclusive tolerance and fractional deltas', () => {
  const moving = box('moving', 4.25, 5, 7.25, 9);
  const sibling = box('sibling', 4, 5.5, 7, 9.5);
  const siblings = Object.freeze([moving, sibling, box('distant', 15, 15, 20, 20)]);
  assert.deepEqual(findSnapGuides(moving, siblings, Object.freeze({ tolerance: 0.5 })), {
    delta: { x: 0.5, y: -0.25 },
    guides: [
      { axis: 'cols', at: 5.5, from: 4, to: 7.25, delta: 0.5, movingEdge: 'left', siblingEdge: 'left',
        siblingId: 'sibling' },
      { axis: 'cols', at: 7.5, from: 4, to: 7.25, delta: 0.5, movingEdge: 'cx', siblingEdge: 'cx',
        siblingId: 'sibling' },
      { axis: 'cols', at: 9.5, from: 4, to: 7.25, delta: 0.5, movingEdge: 'right', siblingEdge: 'right',
        siblingId: 'sibling' },
      { axis: 'rows', at: 4, from: 5, to: 9.5, delta: -0.25, movingEdge: 'top', siblingEdge: 'top',
        siblingId: 'sibling' },
      { axis: 'rows', at: 5.5, from: 5, to: 9.5, delta: -0.25, movingEdge: 'cy', siblingEdge: 'cy',
        siblingId: 'sibling' },
      { axis: 'rows', at: 7, from: 5, to: 9.5, delta: -0.25, movingEdge: 'bottom', siblingEdge: 'bottom',
        siblingId: 'sibling' },
    ],
  });
  assert.deepEqual(findSnapGuides(moving, siblings, { tolerance: 0.49 }).delta, { x: 0, y: -0.25 });
  assert.equal(findSnapGuides(moving, siblings).guides.length, 6);
});

test('snap picks the closest line, then a matching edge, then the lower line independent of sibling order', () => {
  const moving = box('moving', 10, 10, 14, 14);
  const across = box('across', 20, 5, 21, 9), plus = box('plus', 22, 11, 23, 20);
  const minus = box('minus', 24, 9, 25, 20), minus2 = box('A', 26, 9, 27, 20);
  const closer = box('closer', 28, 5, 29, 9.5);
  const opts = { tolerance: 1 };
  const matching = findSnapGuides(moving, [across, plus], opts);
  assert.deepEqual(matching.delta, { x: 1, y: 0 });
  assert.equal(matching.guides[0].siblingEdge, 'right');
  assert.deepEqual(findSnapGuides(moving, [across, plus, closer], opts).delta, { x: -0.5, y: 0 });

  const tied = findSnapGuides(moving, [minus, plus, minus2], opts);
  assert.deepEqual(tied.delta, { x: -1, y: 0 });
  assert.deepEqual(tied.guides.map((g) => g.siblingId), ['A', 'minus', 'plus']);
  assert.deepEqual(findSnapGuides(moving, [minus2, plus, minus], opts), tied);
});

test('snap reports exact contacts at zero tolerance and ignores invalid or self rectangles', () => {
  const moving = box('moving', 1, 4, 3, 6), adjacent = box('adjacent', 7, 6, 8, 9);
  const empty = { guides: [], delta: { x: 0, y: 0 } };
  const exact = findSnapGuides(moving, [moving, box('invalid', NaN, 6, 8, 9), adjacent], { tolerance: 0 });
  assert.deepEqual(exact, {
    delta: empty.delta, guides: [
      { axis: 'cols', at: 6, from: 1, to: 8, delta: 0, movingEdge: 'right', siblingEdge: 'left',
        siblingId: 'adjacent' },
    ],
  });
  assert.deepEqual(findSnapGuides(moving, []), empty);
  assert.deepEqual(findSnapGuides(moving, [adjacent], { tolerance: -1 }), empty);
  assert.deepEqual(findSnapGuides(box('invalid', 1, 4, 3, Infinity), [adjacent]), empty);
});

test('tidy packing resolves overlapping boxes into deterministic rows with the requested separation', () => {
  const limits = Object.freeze(/** @type {const} */ ([1, 1, 8, 9]));
  const a = box('a', 3, 2, 5, 5), b = box('b', 3, 2, 5, 5), c = box('c', 3, 3, 6, 7);
  const rects = Object.freeze([b, c, a]);
  const plan = planTidyPack(rects, limits, 1);
  assert.deepEqual(plan, {
    ok: true, gap: 1,
    places: { a: { area: [1, 1, 3, 4] }, b: { area: [1, 5, 3, 8] }, c: { area: [4, 1, 7, 5] } },
  });
  if (plan.ok) assertLayout(plan.places, rects, limits, 1);
  assert.deepEqual(planTidyPack([c, a, b], limits, 1), plan);
});

test('tidy packing can fill a short column beside a taller first box', () => {
  const rects = [box('a', 1, 1, 5, 3), box('b', 2, 1, 3, 3), box('c', 3, 1, 4, 3)];
  const limits = /** @type {const} */ ([2, 3, 6, 8]);
  const plan = planTidyPack(rects, limits, 1);
  assert.deepEqual(plan, {
    ok: true, gap: 1,
    places: { a: { area: [2, 3, 6, 5] }, b: { area: [2, 6, 3, 8] }, c: { area: [4, 6, 5, 8] } },
  });
  if (plan.ok) assertLayout(plan.places, rects, limits, 1);
});

test('tidy packing handles empty selections and rejects overfull layouts without partial places', () => {
  const limits = /** @type {const} */ ([1, 1, 3, 5]);
  const rects = [box('a', 1, 1, 3, 3), box('b', 1, 1, 3, 3)];
  assert.deepEqual(planTidyPack([], limits), { ok: true, places: {}, gap: 0 });
  assert.deepEqual(planTidyPack(rects, limits), {
    ok: true, gap: 0, places: { a: { area: [1, 1, 3, 3] }, b: { area: [1, 3, 3, 5] } },
  });
  assert.deepEqual(planTidyPack(rects, limits, 1), { ok: false, reason: 'insufficient-pack-space' });
  assert.deepEqual(planTidyPack(rects, limits, 0.5), { ok: false, reason: 'invalid-gap' });
});

test('plans treat block ids as own keys and return areas detached from the frozen inputs', () => {
  const rect = box('__proto__', 1, 1, 2, 2), rects = Object.freeze([rect]);
  for (const plan of [planEqualGapDistribution(rects, 'cols', bounds), planTidyPack(rects, bounds)]) {
    assert.equal(plan.ok, true);
    if (!plan.ok) continue;
    assert.ok(Object.hasOwn(plan.places, rect.id));
    assert.notEqual(plan.places[rect.id].area, rect.area);
    plan.places[rect.id].area[0] = 10;
    assert.deepEqual(rect.area, [1, 1, 2, 2]);
  }
});
