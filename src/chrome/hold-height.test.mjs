import { equal, throws } from 'node:assert/strict';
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

test('a hold lets go after work that returns nothing, rejects or throws', async () => {
  for (const work of [() => undefined, () => Promise.reject(new Error('no')), () => { throw new Error('no'); }]) {
    const node = box(10);
    try { await holdHeight(node, work); } catch { /* the caller sees the failure */ }
    await new Promise((resolve) => setTimeout(resolve));
    equal(node.style.minBlockSize, '');
  }
  throws(() => holdHeight(box(1), () => { throw new TypeError('seen'); }), TypeError);
});

test('a newer hold takes over, so the older one ending does not let go early', async () => {
  const node = box(300);
  const [one, first] = later(), [two, second] = later();
  holdHeight(node, () => one);
  Object.assign(node, { getBoundingClientRect: () => ({ height: 320 }) });
  holdHeight(node, () => two);
  first();
  await new Promise((resolve) => setTimeout(resolve));
  equal(node.style.minBlockSize, '320px');
  second();
  await new Promise((resolve) => setTimeout(resolve));
  equal(node.style.minBlockSize, '');
});

test('without a node the work just runs', () => equal(holdHeight(null, () => 7), 7));
