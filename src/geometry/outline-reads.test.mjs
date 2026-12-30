// Documents, frames, outlines and bounds handed to the outline are read as own data: no prototype, getter, replaced
// built-in or proxy trap decides an order, a heading, a finding or a jump, and a section inside itself ends.
import assert from 'node:assert/strict';
import test from 'node:test';
import { computeOutlineReadingOrder, extractOutline } from './outline.js';

/** @param {string} id @param {number} level @param {string} text @returns {any} */
const heading = (id, level, text) => ({ type: 'heading', id, level, heading: text });
/** @returns {any} */ const section = (/** @type {string} */ id, /** @type {any[]} */ ...blocks) =>
  ({ type: 'section', id, blocks });

test('a section inside itself is walked once and deep nesting overflows nothing', () => {
  const loop = section('loop', heading('h', 1, 'Loop'));
  loop.blocks.push(loop);
  assert.deepEqual(extractOutline(loop).flat.map((h) => h.slug), ['loop']);
  let deep = section('deep-0', heading('bottom', 1, 'Bottom'));
  for (let i = 1; i < 30000; i++) deep = section(`deep-${i}`, deep);
  assert.deepEqual(computeOutlineReadingOrder({ blocks: [deep] }), ['bottom']);
});
