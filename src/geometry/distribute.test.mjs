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
