import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_VISITS } from './portable-bridge-read.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';
const limited = (error) => error instanceof TypeError && /within the read limits/.test(error.message);
/** @param {unknown} error */
const pathOf = (error) => /** @type {Record<string, unknown>} */ (error).path;

test('a deep, wide or cyclic list at the top is refused, never a hang or a stack overflow', () => {
  let deep = /** @type {unknown} */ ([]);
  for (let i = 0; i < 100000; i++) deep = [deep];
  assert.throws(() => toPortableDoc(deep), limited);
  assert.throws(() => fromPortableDoc(deep), limited);
  assert.throws(() => toPortableDoc(new Array(MAX_VISITS).fill(0)), limited);
  const loop = /** @type {unknown[]} */ ([]);
  loop.push(loop);
  assert.throws(() => fromPortableDoc(loop), (error) => error instanceof TypeError && pathOf(error) === 'portable.0');
  assert.throws(() => toPortableDoc([]), (error) => error instanceof TypeError && pathOf(error) === 'agility');
});
