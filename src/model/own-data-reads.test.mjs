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
