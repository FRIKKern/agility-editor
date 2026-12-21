import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_VISITS } from './portable-bridge-read.js';
import { fromPortableDoc, toPortableDoc } from './portable-bridge.js';

/** @param {unknown} extra what the document holds at `extra`, met at depth 1 */
const fixture = (extra) => ({ blocks: [{ id: 'a', type: 'paragraph', text: 'Hello' }], extra });
const limited = (error) => error instanceof TypeError && /within the read limits/.test(error.message);
const exports = (extra) => /** @type {unknown[]} */ (toPortableDoc(fixture(extra)).extra);
/** @param {unknown} error */
const pathOf = (error) => /** @type {Record<string, unknown>} */ (error).path;

/** `levels` records, one inside the next, around `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}

test('every visit costs a step, and so does every listed key', () => {
  // A list of n items costs n + 1 keys and n + 1 visits.
  const room = Math.floor(MAX_VISITS / 2) - 100;
  for (const item of [0, null, 'x', true]) {
    assert.equal(exports(new Array(room).fill(item)).length, room);
    assert.throws(() => exports(new Array(room + 200).fill(item)), limited, String(item));
  }
});

test('an object met again is charged again, so a shared record cannot multiply the work', () => {
  const shared = { a: 1, b: 2 };
  const many = Math.ceil(MAX_VISITS / 3);
  assert.throws(() => exports(new Array(many).fill(shared)), limited);
  assert.equal(exports(new Array(Math.floor(MAX_VISITS / 5)).fill(shared)).length, Math.floor(MAX_VISITS / 5));
});

test('the budget belongs to one call, never the module', () => {
  const part = new Array(Math.floor(MAX_VISITS * 0.4)).fill(0);
  for (let i = 0; i < 3; i++) assert.equal(exports(part).length, part.length);
  const payload = toPortableDoc(fixture(part));
  for (let i = 0; i < 3; i++)
    assert.equal(/** @type {unknown[]} */ (fromPortableDoc(payload).extra).length, part.length);
});

test('a key list is charged before any of its keys is described', () => {
  let described = 0;
  const wide = new Proxy({}, {
    ownKeys: () => Array.from({ length: MAX_VISITS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.throws(() => exports(wide), (error) => limited(error) && pathOf(error) === 'agility.extra');
  assert.equal(described, 0);
});

test('depth is checked on every visit, a primitive leaf included', () => {
  assert.deepEqual(exports(nest(MAX_DEPTH - 1, 'leaf')), nest(MAX_DEPTH - 1, 'leaf'));
  assert.throws(() => exports(nest(MAX_DEPTH, 'leaf')), limited);
  assert.throws(() => exports(nest(MAX_DEPTH, null)), limited);
  assert.throws(() => exports(nest(100000, 0)), limited);
  assert.throws(() => fromPortableDoc({ blocks: [], deep: nest(MAX_DEPTH, 1) }), limited);
});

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
