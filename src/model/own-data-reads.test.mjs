// own-data.js reads with the built-ins taken at load: a page that later replaces a Reflect, Object, Array, Number or
// Set member, or Set itself, changes nothing read, and no replacement, getter or get trap runs. Every plant is put
// back in a finally before anything asserts, and Array.prototype's length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { copyOwn, isList, ownData, ownItems, ownLength, ownList, ownRecord } from './own-data.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const define = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor, remove = Reflect.deleteProperty;
const ARRAY_LENGTH = Array.prototype.length;

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields
 * @returns {PropertyDescriptor} */
const slot = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `read` with each [target, key, descriptor] planted, then puts every one back whatever happens. Index loops
 * only, so a planted member never runs the setup or the cleanup.
 * @template T @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => T} read @returns {T} */
function planted(plants, read) {
  /** @type {(PropertyDescriptor | undefined)[]} */ const saved = [];
  for (let i = 0; i < plants.length; i++) saved[i] = describe(plants[i][0], plants[i][1]);
  try {
    for (let i = 0; i < plants.length; i++) {
      define(plants[i][0], plants[i][1], slot({ configurable: true, ...plants[i][2] }));
    }
    return read();
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      const target = plants[i][0], key = plants[i][1], had = saved[i];
      remove(target, key);
      if (had) define(target, key, slot(had));
    }
    define(Array.prototype, 'length', slot({ value: ARRAY_LENGTH }));
  }
}

/** A replacement that counts its calls and throws, called or constructed. @param {object} target
 * @param {PropertyKey} key @param {{ calls: number }} seen @returns {[object, PropertyKey, PropertyDescriptor]} */
const spy = (target, key, seen) => [target, key, slot({ writable: true, value: function () {
  seen.calls++;
  throw new Error(`${String(key)} ran`);
} })];
/** A replacement that counts its calls and lies with `lure`. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @param {unknown} lure @returns {[object, PropertyKey, PropertyDescriptor]} */
const liar = (target, key, seen, lure) => [target, key, slot({ writable: true, value: () => { seen.calls++;
  return lure; } })];

const list = () => ['a', , { b: [1, { c: 2 }] }];
const record = () => ({ x: 1, list: list(), get hidden() { throw new Error('getter ran'); } });
const READS = [() => isList(list()), () => ownData(record()), () => ownItems(list()), () => ownLength(list()),
  () => ownList(list()), () => copyOwn(record()), () => copyOwn({ deep: { deeper: [list()] } }),
  () => ownRecord(record()), () => ownRecord(list())];
/** Every reader once, on fresh values, with an index loop only; a throw is kept as the result. */
function readAll() {
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < READS.length; i++) {
    let got;
    try { got = READS[i](); } catch (error) { got = { threw: error }; }
    define(out, i, slot({ value: got, writable: true, enumerable: true, configurable: true }));
  }
  return out;
}
const CLEAN = [true, { __proto__: null, x: 1, list: list() }, [[0, 'a'], [2, { b: [1, { c: 2 }] }]], 3,
  { length: 3, items: ['a', { b: [1, { c: 2 }] }] }, { x: 1, list: list() }, { deep: { deeper: [list()] } },
  { __proto__: null, x: 1, list: list() }, { __proto__: null }];

test('an untouched page reads as it always has', () => {
  assert.deepEqual(readAll(), CLEAN);
});

test('a page that replaces built-ins after load runs none of them and changes nothing read', () => {
  const seen = { calls: 0 };
  const got = planted([
    spy(Reflect, 'apply', seen), spy(Reflect, 'construct', seen), spy(Reflect, 'defineProperty', seen),
    spy(Reflect, 'ownKeys', seen), spy(Reflect, 'getOwnPropertyDescriptor', seen), spy(Object, 'hasOwn', seen),
    spy(Object, 'create', seen), spy(Object, 'keys', seen), spy(Object, 'defineProperty', seen),
    spy(Object, 'getOwnPropertyDescriptor', seen), spy(Array, 'isArray', seen), spy(Number, 'isInteger', seen),
    spy(Number, 'isSafeInteger', seen), spy(globalThis, 'Set', seen), spy(Set.prototype, 'has', seen),
    spy(Set.prototype, 'add', seen), spy(Set.prototype, 'delete', seen), spy(Array.prototype, Symbol.iterator, seen),
  ], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});

test('built-ins replaced with liars after load are never asked', () => {
  const seen = { calls: 0 }, forged = { value: 'forged', enumerable: true, writable: true, configurable: true };
  const got = planted([
    liar(Object, 'hasOwn', seen, true), liar(Object, 'getOwnPropertyDescriptor', seen, forged),
    liar(Reflect, 'ownKeys', seen, ['forged']), liar(Object, 'keys', seen, []), liar(Object, 'create', seen, {}),
    liar(Array, 'isArray', seen, false), liar(Number, 'isInteger', seen, false),
    liar(Number, 'isSafeInteger', seen, false), liar(Set.prototype, 'has', seen, true),
    liar(Reflect, 'defineProperty', seen, true),
  ], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});

test('an index planted on Array.prototype or Object.prototype is never set, read or lent to a hole', () => {
  const seen = { calls: 0 };
  /** @param {object} target @param {string} key @returns {[object, PropertyKey, PropertyDescriptor]} */
  const trap = (target, key) => [target, key, slot({ get: () => { seen.calls++; return 'lure'; },
    set: () => { seen.calls++; } })];
  const got = planted([trap(Array.prototype, '0'), trap(Array.prototype, '1'), trap(Object.prototype, 'x'),
    trap(Object.prototype, '__proto__')], readAll);
  assert.equal(seen.calls, 0);
  assert.deepEqual(got, CLEAN);
});

test('a hostile proxy is read only through its descriptors, and its trap errors never come out', () => {
  const seen = { calls: 0 };
  const watched = new Proxy({ a: 1, list: ['x'] }, { get: () => { seen.calls++; return 'lure'; } });
  assert.deepEqual(ownData(watched), { __proto__: null, a: 1, list: ['x'] });
  assert.deepEqual(copyOwn(watched), { a: 1, list: ['x'] });
  const accessor = new Proxy({}, { ownKeys: () => ['a'], getOwnPropertyDescriptor: () => ({ get() { seen.calls++; },
    enumerable: true, configurable: true }) });
  assert.deepEqual(ownData(accessor), { __proto__: null });
  const thrower = () => { throw new Error('trap'); };
  const hostile = new Proxy([1], { ownKeys: thrower, getOwnPropertyDescriptor: thrower, isExtensible: thrower });
  assert.equal(ownData(hostile), null);
  assert.equal(ownLength(hostile), -1);
  assert.deepEqual(ownList(hostile), { length: -1, items: [] });
  assert.equal(copyOwn(hostile), undefined);
  const { proxy, revoke } = Proxy.revocable([1], {});
  revoke();
  assert.equal(isList(proxy), false);
  assert.deepEqual(ownRecord(proxy), { __proto__: null });
  assert.equal(seen.calls, 0);
});
