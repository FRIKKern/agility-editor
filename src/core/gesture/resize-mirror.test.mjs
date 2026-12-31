// mirrorsPull, mirrorSpan and mirrorArea on synthetic spans and areas [r0, c0, r1, c1] with exclusive ends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mirrorsPull, mirrorSpan, mirrorArea } from './resize-mirror.js';

/** @typedef {import('./resize-mirror.js').Area} Area */

test('mirrorsPull: Alt on a lone block only', () => {
  assert.equal(mirrorsPull({ altKey: true }, null), true);
  assert.equal(mirrorsPull({ altKey: true }, { ids: ['a', 'b'] }), false);
  assert.equal(mirrorsPull({ altKey: false }, null), false);
  assert.equal(mirrorsPull({}, null), false);
});

/** @type {[string, [number, number, number, number, number, number, boolean], [number, number]][]} */
const SPANS = [
  ['a grow moves both edges out', [5, 9, 2, 1, 1, 25, true], [3, 11]],
  ['a shrink within the floor moves both edges in', [5, 9, -1, 1, 1, 25, true], [6, 8]],
  ['a shrink stops at the floor', [5, 9, -3, 1, 1, 25, true], [6, 8]],
  ['each edge stops at lo and hi', [2, 9, 3, 1, 1, 10, true], [1, 10]],
  ['pixels shrink by half the room', [0, 10, -5, 1, -Infinity, Infinity, false], [4.5, 5.5]],
  ['whole lines round the half down', [0, 10, -5, 1, -Infinity, Infinity, true], [4, 6]],
  ['a span already under its floor does not shrink', [5, 6, -2, 3, 1, 25, true], [5, 6]],
];

const failing = (fn) => SPANS.filter(([, args, want]) => {
  try { assert.deepEqual(fn(...args), want); return false; } catch { return true; }
}).map(([what]) => what);

for (const [what, args, want] of SPANS) test(`mirrorSpan: ${what}`, () => assert.deepEqual(mirrorSpan(...args), want));

/** @type {[string, string, Area, Area, number, number, Area][]} what, dir, orig, area, leastCols, lastLine, want */
const AREAS = [
  ['east pulled 2 out: west moves 2 out', 'e', [2, 5, 4, 9], [2, 5, 4, 11], 1, 25, [2, 3, 4, 11]],
  ['west pulled 1 out: east moves 1 out', 'w', [2, 5, 4, 9], [2, 4, 4, 9], 1, 25, [2, 4, 4, 10]],
  ['south pulled 2 down: the top stops at row 1', 's', [2, 5, 4, 9], [2, 5, 6, 9], 1, 25, [1, 5, 6, 9]],
  ['north pulled 1 up: the bottom moves 1 down', 'n', [3, 5, 5, 9], [2, 5, 5, 9], 1, 25, [2, 5, 6, 9]],
  ['a corner mirrors both axes', 'se', [3, 5, 5, 9], [3, 5, 6, 11], 1, 25, [2, 3, 6, 11]],
  ['an east shrink stops at the column floor', 'e', [2, 5, 4, 9], [2, 5, 4, 6], 2, 25, [2, 6, 4, 8]],
  ['the east edge stops at the last line', 'e', [2, 21, 4, 24], [2, 21, 4, 26], 1, 25, [2, 19, 4, 25]],
];
for (const [what, dir, orig, area, least, last, want] of AREAS)
  test(`mirrorArea: ${what}`, () => assert.deepEqual(mirrorArea(dir, orig, area, least, last), want));

test('a broken twin with no shrink floor fails a case', () => {
  const twin = (o0, o1, d, least, lo, hi) => [Math.max(lo, o0 - d), Math.min(hi, o1 + d)];
  assert.deepEqual(failing(mirrorSpan), []);
  assert.ok(failing(twin).includes('a shrink stops at the floor'), 'the twin with no floor passed every case');
});
