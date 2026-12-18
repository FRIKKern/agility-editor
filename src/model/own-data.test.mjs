// The own-data readers run beside page code that may have replaced a prototype's iterator, method or accessor field,
// and they read stored values that may be proxies. Each pollution below is planted only for the one synchronous read
// and removed in `finally` before anything asserts, so the test runner never sees it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { isList, ownData, ownItems, ownLength, ownList, copyOwn, ownRecord } from './own-data.js';

/** Defines each [target, key, descriptor] (undefined deletes it) and returns what puts every one back, last first.
 * Everything is saved before anything is planted, and only indexed reads run after, so no plant trips the helper.
 * Array.prototype is itself an array: an index planted on it grows its length, which deleting the index leaves
 * behind, so its length is put back last. @param {[object, PropertyKey, PropertyDescriptor | undefined][]} plants */
function plant(plants) {
  const data = (/** @type {object} */ desc) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...desc });
  const saved = plants.map(([target, key]) => Reflect.getOwnPropertyDescriptor(target, key));
  const length = Array.prototype.length;
  for (let i = 0; i < plants.length; i++) {
    const target = plants[i][0], key = plants[i][1], desc = plants[i][2];
    if (desc) Reflect.defineProperty(target, key, data({ configurable: true, ...desc }));
    else Reflect.deleteProperty(target, key);
  }
  return () => {
    for (let i = plants.length - 1; i >= 0; i--) {
      const target = plants[i][0], key = plants[i][1], desc = saved[i];
      Reflect.deleteProperty(target, key);
      if (desc) Reflect.defineProperty(target, key, data(desc));
    }
    Array.prototype.length = length;
  };
}

const list = () => ['a', , { b: [1, { c: 2 }] }];
const record = () => ({ x: 1, list: list() });
/** Every reader once, on fresh values, with indexed loops only; a throw is kept as the result. */
function readAll() {
  const out = /** @type {Record<string, unknown>} */ ({});
  const reads = {
    isList: () => isList(list()), ownData: () => ownData(record()), ownItems: () => ownItems(list()),
    ownLength: () => ownLength(list()), ownList: () => ownList(list()), copyOwn: () => copyOwn(record()),
    ownRecord: () => ownRecord(record()),
  };
  const names = /** @type {(keyof typeof reads)[]} */ (Object.keys(reads));
  for (let i = 0; i < names.length; i++) {
    try { out[names[i]] = reads[names[i]](); } catch (error) { out[names[i]] = { threw: String(error) }; }
  }
  return out;
}
/** @param {[object, PropertyKey, PropertyDescriptor | undefined][]} plants */
function readUnder(plants) {
  const restore = plant(plants);
  try { return readAll(); } finally { restore(); }
}

const clean = {
  isList: true,
  ownData: { __proto__: null, x: 1, list: list() },
  ownItems: [[0, 'a'], [2, { b: [1, { c: 2 }] }]],
  ownLength: 3,
  ownList: { length: 3, items: ['a', { b: [1, { c: 2 }] }] },
  copyOwn: record(),
  ownRecord: { __proto__: null, x: 1, list: list() },
};
const value = (/** @type {unknown} */ v) => ({ value: v, writable: true });
const getter = (/** @type {unknown} */ v) => ({ get: () => v, set() {} });
const nothing = function* () {};
const POLLUTIONS = {
  'Array.prototype[Symbol.iterator] yields nothing': [[Array.prototype, Symbol.iterator, value(nothing)]],
  'Array.prototype[Symbol.iterator] throws': [
    [Array.prototype, Symbol.iterator, value(() => { throw new Error('iterated'); })],
  ],
  'Object.prototype[Symbol.iterator] stands in once Array.prototype has none': [
    [Array.prototype, Symbol.iterator, undefined],
    [Object.prototype, Symbol.iterator, value(function* () { yield 'forged'; })],
  ],
  'Array.prototype filter, map and sort replaced': [
    [Array.prototype, 'filter', value(() => [])], [Array.prototype, 'map', value(() => [])],
    [Array.prototype, 'sort', value(function () { return this.reverse(); })],
  ],
  'Array.prototype.constructor forges a species': [
    [Array.prototype, 'constructor', value({ [Symbol.species]: function () { return Object.freeze([]); } })],
  ],
  'RegExp.prototype.exec matches nothing': [[RegExp.prototype, 'exec', value(() => null)]],
  'Set.prototype.has says every value was seen': [[Set.prototype, 'has', value(() => true)]],
  'Object.prototype get and set make every descriptor mixed': [
    [Object.prototype, 'get', value(() => 'forged')], [Object.prototype, 'set', value(() => {})],
  ],
  'Object.prototype value, enumerable and writable forged': [
    [Object.prototype, 'value', value('forged')], [Object.prototype, 'enumerable', value(true)],
    [Object.prototype, 'writable', value(false)],
  ],
  'index setters and getters on Array.prototype and Object.prototype': [
    [Array.prototype, '0', getter('forged')], [Array.prototype, '1', getter('forged')],
    [Object.prototype, '0', getter('forged')], [Object.prototype, '1', getter('forged')],
  ],
};

for (const [name, plants] of Object.entries(POLLUTIONS)) {
  test(`own-data readers ignore ${name}`, () => {
    const got = readUnder(/** @type {any} */ (plants));
    const readers = /** @type {(keyof typeof clean)[]} */ (Object.keys(clean));
    const wrong = readers.filter((r) => !isDeepStrictEqual(got[r], clean[r]));
    assert.deepEqual(wrong.map((r) => [r, got[r]]), []);
    assert.equal(Array.prototype.length, 0);
  });
}

/** A proxy of an array whose `length` reads as `length`: the target's length is writable, so any value passes.
 * @param {unknown} length */
const lengthProxy = (length) => new Proxy(['a', 'b'], {
  getOwnPropertyDescriptor: (t, k) => k !== 'length' ? Reflect.getOwnPropertyDescriptor(t, k)
    : { value: length, writable: true, enumerable: false, configurable: false },
});

test('a length that is no array length gives -1 and no items', () => {
  for (const length of [2 ** 32, 2 ** 53, -1, 1.5, NaN, Infinity, '2', null, undefined]) {
    assert.equal(ownLength(lengthProxy(length)), -1, String(length));
    assert.deepEqual(ownList(lengthProxy(length)), { length: -1, items: [] }, String(length));
  }
  assert.equal(ownLength(lengthProxy(2 ** 32 - 1)), 2 ** 32 - 1);
  assert.deepEqual(ownList(lengthProxy(1)), { length: 1, items: ['a'] });
});

test('item keys come back in index order whatever order a proxy lists them in', () => {
  const backwards = new Proxy(['a', 'b', 'c'], { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  assert.deepEqual(ownItems(backwards), [[0, 'a'], [1, 'b'], [2, 'c']]);
  assert.deepEqual(ownList(backwards), { length: 3, items: ['a', 'b', 'c'] });
  const odd = Object.assign(['a'], { '-0': 'x', '01': 'x', '1e3': 'x', ' 1': 'x', '1.0': 'x' });
  assert.deepEqual(ownItems(odd), [[0, 'a']]);
});

test('a key past the last array index, 2^32 - 2, is no item: no list can hold it', () => {
  const past = Object.assign(['a'], { 4294967294: 'last', 4294967295: 'past', 9007199254740991: 'past' });
  assert.deepEqual(ownItems(past), [[0, 'a'], [4294967294, 'last']]);
});

test('a revoked proxy or a throwing trap reads as nothing and never throws', () => {
  const { proxy: revoked, revoke } = Proxy.revocable([], {});
  revoke();
  const boom = () => { throw new Error('trap'); };
  const hostile = [revoked, new Proxy([1], { ownKeys: boom }), new Proxy([1], { getOwnPropertyDescriptor: boom })];
  for (const item of hostile) {
    assert.equal(ownData(item), null);
    assert.deepEqual(ownItems(item), []);
    assert.equal(copyOwn(item), undefined);
  }
  assert.equal(isList(revoked), false);
  assert.equal(ownLength(revoked), -1);
  assert.deepEqual(ownRecord(revoked), { __proto__: null });
  const accessor = new Proxy({}, {
    ownKeys: () => ['a'], getOwnPropertyDescriptor: () => ({ get: boom, enumerable: true, configurable: true }),
  });
  assert.deepEqual(ownData(accessor), { __proto__: null });
});
