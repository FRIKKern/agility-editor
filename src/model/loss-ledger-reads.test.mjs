import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blockLedger, ledgerSignoff, lossLedger, typeLedger } from './loss-ledger.js';

const OriginalTypeError = TypeError, OriginalRangeError = RangeError;
const NOT_A_MAP = /^the map must be own data/;
const NOT_DROPS = /^the drops must be a list of own path strings$/;

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/** The error `read` throws, or undefined. Taken before any assert runs, so a replaced global never reaches assert.
 * @param {() => unknown} read @returns {any} */
function thrown(read) {
  try {
    read();
  } catch (error) {
    return error;
  }
}

/** Runs `read` with `key` of `owner` set to `value`, and always puts the original back.
 * @param {any} owner @param {PropertyKey} key @param {unknown} value @param {() => unknown} read */
function replaced(owner, key, value, read) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, field(value));
  try {
    return read();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** A block ledger with no binding. @param {unknown} map @param {unknown} drops */
const ledger = (map, drops) =>
  blockLedger('heading', 'paragraph', /** @type {any} */ (map), false, /** @type {any} */ (drops));

/** `target` behind a proxy that counts each getOwnPropertyDescriptor per key and every get.
 * @param {object} target */
function counted(target) {
  /** @type {Record<string, number>} */ const described = {};
  const count = { get: 0, described };
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(object, key) {
      described[String(key)] = (described[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(object, key);
    },
    get(object, key, receiver) {
      count.get += 1;
      return Reflect.get(object, key, receiver);
    },
  });
  return { proxy, count };
}

test('a replaced Object or Array member changes no ledger', () => {
  const kept = ['align', 'content', 'text'];
  /** @type {[any, PropertyKey, unknown, () => unknown][]} */
  const cases = [
    [Object, 'freeze', (/** @type {unknown} */ value) => value,
      () => Object.isFrozen(lossLedger('heading', 'paragraph'))],
    [Array.prototype, 'filter', () => [], () => lossLedger('heading', 'paragraph').kept],
    [Array.prototype, 'includes', () => false, () => lossLedger('heading', 'paragraph').kept],
    [Array.prototype, 'sort', function () { return this; },
      () => ledger({ text: 'text', heading: 'heading' }, []).kept],
    [Array.prototype, 'map', () => [], () => ledger({ heading: 'text' }, []).mapped.length],
    [Object, 'entries', () => [], () => ledger({ heading: 'text' }, []).kept],
    [Array.prototype, Symbol.iterator, function* () { yield 'planted'; }, () => ledger({}, ['level']).dropped],
    [Object, 'fromEntries', () => ({}), () => Object.keys(typeLedger('heading').conversions).length],
    [Object, 'keys', () => [], () => ledgerSignoff().total],
  ];
  const expected = [true, kept, kept, ['heading', 'text'], 1, ['heading'], ['level'], 4, 30];
  const got = cases.map(([owner, key, value, read]) => replaced(owner, key, value, read));
  assert.deepEqual(got, expected);
});

test('a replaced Symbol with a planted array iterator changes no drops', () => {
  const iterator = Symbol.iterator, planted = function* () { yield 'planted'; };
  const got = replaced(globalThis, 'Symbol', { iterator: 'not the iterator' },
    () => replaced(Array.prototype, iterator, planted, () => ledger({}, ['level']).dropped));
  assert.deepEqual(got, ['level']);
});

test('a replaced Object.hasOwn, RangeError or TypeError changes no lookup and no refusal', () => {
  const lookup = replaced(Object, 'hasOwn', () => true, () => thrown(() => lossLedger('toString', 'paragraph')));
  class Planted extends Error {}
  const range = replaced(globalThis, 'RangeError', Planted, () => thrown(() => lossLedger('missing', 'paragraph')));
  const type = replaced(globalThis, 'TypeError', Planted, () => thrown(() => ledger(null, [])));
  const map = replaced(Map.prototype, 'get', () => undefined, () => ledger({ heading: 'text' }, ['level']).kept);
  assert.equal(globalThis.RangeError, OriginalRangeError);
  assert.equal(globalThis.TypeError, OriginalTypeError);
  assert.ok(lookup instanceof OriginalRangeError && /source type has no contract/.test(lookup.message));
  assert.ok(range instanceof OriginalRangeError && !(range instanceof Planted));
  assert.ok(type instanceof OriginalTypeError && !(type instanceof Planted));
  assert.deepEqual(map, ['heading']);
});

test('a map and drops are described once per key, an alias shares one read, and no get trap runs', () => {
  const map = counted({ heading: 'text', label: 'label' });
  const result = ledger(map.proxy, ['level']);
  assert.deepEqual(result.mapped, [{ from: 'heading', to: 'text' }, { from: 'label', to: 'label' }]);
  assert.deepEqual(map.count, { get: 0, described: { heading: 1, label: 1 } });
  // One array as both map and drops: '0' read as a map key and index 0 read as a drop share one description.
  const both = counted(['text']);
  const aliased = ledger(both.proxy, both.proxy);
  assert.deepEqual([aliased.mapped, aliased.dropped], [[{ from: '0', to: 'text' }], ['text']]);
  assert.deepEqual(both.count, { get: 0, described: { 0: 1, length: 1 } });
});

test('an accessor, a hole, a prototype item, a non-string or a trap throw refuses with a TypeError', () => {
  let ran = 0;
  const getter = { get heading() { ran += 1; return 'text'; } };
  const drop = Object.defineProperty([], 0, { get() { ran += 1; return 'level'; }, enumerable: true });
  const trap = new Proxy([], { ownKeys() { throw new Error('trap'); }, get() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const length = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Array.prototype, 'length'));
  /** @type {any[]} */ let errors;
  try {
    Object.defineProperty(Array.prototype, 0, field('planted'));
    errors = [thrown(() => ledger(getter, [])), thrown(() => ledger({}, drop)), thrown(() => ledger({}, [, 'x'])),
      thrown(() => ledger({}, Array(1))), thrown(() => ledger({ heading: 7 }, [])), thrown(() => ledger({}, [7])),
      thrown(() => ledger(trap, [])), thrown(() => ledger({}, trap))];
  } finally {
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 0), false);
  assert.equal(ran, 0, 'no getter ran');
  const expected = [NOT_A_MAP, NOT_DROPS, NOT_DROPS, NOT_DROPS, NOT_A_MAP, NOT_DROPS, NOT_A_MAP, NOT_DROPS];
  for (let i = 0; i < expected.length; i += 1) {
    assert.ok(errors[i] instanceof TypeError, `case ${i}: ${errors[i]}`);
    assert.match(errors[i].message, expected[i], `case ${i}`);
  }
});

test('a planted Object.prototype get, setter or iterator and an inherited entry leave a ledger as own data', () => {
  /** @type {any} */ let result;
  let ran = 0;
  const proto = /** @type {any} */ (Object.prototype);
  try {
    Object.defineProperty(proto, 'get', field(() => 'planted'));
    Object.defineProperty(proto, 'heading', { set() { ran += 1; }, configurable: true });
    Object.defineProperty(proto, Symbol.iterator, field(function* () { yield 'planted'; }));
    result = [ledger(Object.create({ label: 'label' }), ['level']), typeLedger('heading'),
      thrown(() => ledger({ heading: 'text' }, { length: 1, 0: 'level' }))];
  } finally {
    delete proto.get;
    delete proto.heading;
    delete proto[Symbol.iterator];
  }
  for (const key of ['get', 'heading', Symbol.iterator]) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.equal(ran, 0);
  assert.deepEqual([result[0].mapped, result[0].kept, result[0].dropped], [[], [], ['level']]);
  assert.deepEqual(Object.keys(result[1].conversions), ['paragraph', 'eyebrow', 'quote', 'hero']);
  assert.ok(result[2] instanceof TypeError && NOT_DROPS.test(result[2].message),
    'a record with an inherited iterator is no list of drops');
});
