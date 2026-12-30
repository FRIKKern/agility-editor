// One reader per call (derive-read.js): each object's keys and descriptors are read once however often the call
// meets it, a failure is remembered, a function is never read, list items keep index order, and every visit, memo
// hits included, is charged to a budget the call cannot pass: past it there is no suggestion and nothing throws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readingOrder, suggestCompact } from './derive.js';
import { MAX_VISITS } from './derive-read.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} s @param {unknown} f @param {unknown} [c] */
const suggest = (s, f, c) =>
  suggestCompact(/** @type {never} */ (s), /** @type {never} */ (f), /** @type {never} */ (c));
/** @param {unknown} placed */
const order = (placed) => readingOrder(/** @type {never} */ (placed));
/** @param {...unknown} ids */
const section = (...ids) => ({ blocks: ids.map((id) => ({ id })) });
/** @param {unknown} places */
const wide = (places) => ({ cols: 24, ref: true, places });
/** @param {number} row @param {number} [n] */
const stacked = (row, n = 1) => ({ area: [row, 1, row + n, 9] });

test('a list with more keys than the budget suggests nothing, and nothing throws', () => {
  const blocks = new Array(MAX_VISITS + 1).fill(0);
  assert.deepEqual(suggest({ blocks }, wide({})), {});
  assert.deepEqual(order(blocks), []);
  assert.deepEqual(suggest(section('a'), wide({})), { a: stacked(1) });
});
