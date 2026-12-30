// Lists whose key list lies, bound fields behind a changing trap, and sections shared many times over: each read
// once per call, each list checked key by key, and a shared section repeated without being walked again.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOutlineReadingOrder, extractOutline } from './outline.js';

/** @param {string} id @param {number} level @param {string} text @returns {any} */
const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
/** @param {string} id @param {any[]} blocks @returns {any} */
const section = (id, ...blocks) => ({ type: 'section', id, blocks });

test('a section shared at every level is walked once, its locations repeated as before', () => {
  let shared = section('leaf');
  for (let i = 1; i <= 40; i++) shared = section(`level-${i}`, shared, shared);
  assert.deepEqual(computeOutlineReadingOrder({ blocks: [shared] }), []);

  let small = section('leaf', heading('h', 2, 'Leaf'), { type: 'paragraph', id: 'p' });
  for (let i = 1; i <= 8; i++) small = section(`small-${i}`, small, small);
  const order = computeOutlineReadingOrder({ blocks: [small] });
  assert.equal(order.length, 2 * 2 ** 8);
  assert.ok(order.every((id, i) => id === (i % 2 === 0 ? 'h' : 'p')));
  const outline = extractOutline({ blocks: [small] });
  assert.equal(outline.flat.length, 2 ** 8);
  assert.ok(outline.flat.every((h) => h.sectionId === 'leaf'));
});
