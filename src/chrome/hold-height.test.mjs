import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { holdHeight } from './hold-height.js';

/** A node with a height, as far as a hold reads it. @param {number} height */
const box = (height) => /** @type {HTMLElement} */ (/** @type {unknown} */ (
  { style: { minBlockSize: '' }, getBoundingClientRect: () => ({ height }) }));
/** @returns {[Promise<void>, () => void]} */
const later = () => {
  let done = () => {};
  return [new Promise((resolve) => { done = resolve; }), () => done()];
};

test('a hold keeps the height until the returned promise settles, then lets go', async () => {
  const node = box(560);
  const [work, done] = later();
  const result = holdHeight(node, () => work);
  equal(node.style.minBlockSize, '560px');
  await Promise.resolve();
  equal(node.style.minBlockSize, '560px', 'still held while the work is pending');
  done();
  await result;
  await Promise.resolve();
  equal(node.style.minBlockSize, '');
});
