import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_VISITS } from './portable-bridge-read.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @param {unknown} extra what the document holds at `extra`, met at depth 1 */
const fixture = (extra) => ({ blocks: [{ id: 'a', type: 'paragraph', text: 'Hello' }], extra });
const limited = (error) => error instanceof TypeError && /within the read limits/.test(error.message);
const exports = (extra) => /** @type {unknown[]} */ (toPortableDoc(fixture(extra)).extra);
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

test('a list proxy that lies about a huge length is refused before any item is described', () => {
  let described = 0;
  const lying = new Proxy([], {
    getOwnPropertyDescriptor: (target, key) => {
      if (key !== 'length') described++;
      return key === 'length' ? { value: 2 ** 32 - 1, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.throws(() => exports(lying), (error) => error instanceof TypeError && /dense list/.test(error.message));
  assert.equal(described, 0);
});
