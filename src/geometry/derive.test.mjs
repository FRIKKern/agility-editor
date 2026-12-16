// The compact suggestion from the wide frame, on synthetic sections and areas [rowStart, colStart, rowEnd, colEnd].
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestCompact, readingOrder } from './derive.js';

const section = (...ids) => ({ blocks: ids.map((id) => ({ id })) });
const wide = (places) => ({ cols: 24, ref: true, places });
const areas = (places) => Object.fromEntries(Object.entries(places).map(([id, p]) => [id, p.area]));

// No src/model/place.js yet: a local check that every area is full width, at least one row, and none overlap.
function checkAreas(places, cols) {
  const list = Object.values(places).map((p) => p.area);
  for (const [r0, c0, r1, c1] of list) {
    assert.ok(Number.isInteger(r0) && r0 >= 1 && r1 > r0, `rows ${r0}..${r1}`);
    assert.deepEqual([c0, c1], [1, cols + 1]);
  }
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k][0] >= sorted[k - 1][2], 'areas overlap');
}

test('two blocks side by side in wide come out stacked, left first', () => {
  const got = suggestCompact(section('right', 'left'), wide({
    right: { area: [1, 13, 4, 25] },
    left: { area: [1, 1, 3, 13] },
  }));
  assert.deepEqual(Object.keys(got), ['left', 'right']);
  assert.deepEqual(areas(got), { left: [1, 1, 3, 9], right: [3, 1, 6, 9] });
  checkAreas(got, 8);
});

test('overlapping rows count as one band, read left to right', () => {
  // a and c overlap only through b's rows; d starts below all of them.
  const got = suggestCompact(section('a', 'b', 'c', 'd'), wide({
    a: { area: [1, 17, 3, 25] },
    b: { area: [2, 9, 5, 17] },
    c: { area: [4, 1, 6, 9] },
    d: { area: [6, 1, 7, 25] },
  }));
  assert.deepEqual(Object.keys(got), ['c', 'b', 'a', 'd']);
  checkAreas(got, 8);
});

test('rows that only touch are two bands, top first', () => {
  const order = readingOrder([['low', [3, 1, 4, 9]], ['high', [1, 9, 3, 17]]]);
  assert.deepEqual(order.map(([id]) => id), ['high', 'low']);
});

test('a single block keeps its height in rows', () => {
  const got = suggestCompact(section('h1'), wide({ h1: { area: [3, 2, 8, 16], z: 1 } }));
  assert.deepEqual(got, { h1: { area: [1, 1, 6, 9] } });
});

test('cols sets the full width; a zero-height area keeps one row', () => {
  const got = suggestCompact(section('x'), wide({ x: { area: [2, 1, 2, 5] } }), 4);
  assert.deepEqual(got, { x: { area: [1, 1, 2, 5] } });
});

test('a child with no wide place follows the placed ones in block order', () => {
  const got = suggestCompact(section('loose', 'img', 'tail'), wide({ img: { area: [1, 1, 3, 25] } }));
  assert.deepEqual(areas(got), { img: [1, 1, 3, 9], loose: [3, 1, 4, 9], tail: [4, 1, 5, 9] });
  assert.deepEqual(Object.keys(got), ['img', 'loose', 'tail']);
  checkAreas(got, 8);
});

test('ties in a band keep block order', () => {
  const got = suggestCompact(section('b', 'a'), wide({ a: { area: [1, 1, 2, 9] }, b: { area: [1, 1, 3, 9] } }));
  assert.deepEqual(Object.keys(got), ['b', 'a']);
});

test('a derived place keeps its wide focal point, as a clamped copy; a place without one gets none', () => {
  const ref = wide({ img: { area: [1, 1, 5, 13], focal: [0.3, 0.7] }, h: { area: [1, 13, 3, 25] },
    edge: { area: [5, 1, 6, 25], focal: [1.4, -0.1] } });
  const out = suggestCompact(section('img', 'h', 'edge', 'loose'), ref);
  assert.deepEqual(out.img, { area: [1, 1, 5, 9], focal: [0.3, 0.7] });
  assert.deepEqual(out.h, { area: [5, 1, 7, 9] });
  assert.deepEqual(out.edge, { area: [7, 1, 8, 9], focal: [1, 0] });
  assert.deepEqual(out.loose, { area: [8, 1, 9, 9] });
  out.img.focal[0] = 0;
  assert.deepEqual(ref.places.img.focal, [0.3, 0.7]);
});
