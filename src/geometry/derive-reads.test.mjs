// Sections, frames, places, areas and focal points are read as own data: no prototype supplies a key, an accessor or
// a get trap supplies nothing, a hostile proxy reads as no data, no page-replaceable prototype member runs, and every
// derived line is a safe integer.
import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestCompact } from './derive.js';

/** @param {...unknown} ids @returns {any} */
const section = (...ids) => ({ blocks: ids.map((id) => ({ id })) });
/** @param {unknown} places @returns {any} */
const wide = (places) => ({ cols: 24, ref: true, places });
/** @param {number} row @param {number} [n] */
const stacked = (row, n = 1) => ({ area: [row, 1, row + n, 9] });

test('an id named after an Object.prototype member is a block like any other', () => {
  const got = suggestCompact(section('toString', 'constructor'), wide({}));
  assert.deepEqual(got, { toString: stacked(1), constructor: stacked(2) });
});

test('a block called __proto__ is an own key of the suggestion, never its prototype', () => {
  const places = JSON.parse('{"__proto__": {"area": [1, 1, 3, 25]}}');
  const got = suggestCompact(section('__proto__', 'tail'), wide(places));
  assert.equal(Object.getPrototypeOf(got), Object.prototype);
  assert.deepEqual(Object.keys(got), ['__proto__', 'tail']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(got, '__proto__')?.value, stacked(1, 2));
});
