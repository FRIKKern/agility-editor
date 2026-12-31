// Fragments and anchor counts are read with built-ins taken at load: a page that plants prototype members or replaces
// built-ins later changes no fragment or count, and a hostile proxy or value is refused as data with a fresh error.
import assert from 'node:assert/strict';
import test from 'node:test';
import { anchorCount, linkFragment } from './mail-fragments.js';

// Taken before any test plants anything, so putting things back never goes through what a test planted.
const { defineProperty: define, getOwnPropertyDescriptor: describe, getPrototypeOf: protoOf } = Object;
const TYPED = protoOf(Uint8Array.prototype);
const TARGETS = new Map([['kaf%C3%A9', 2], ['é', 1], ['plain', 3]]);
const counts = () => [anchorCount(TARGETS, linkFragment('#kaf%C3%A9')), anchorCount(TARGETS, linkFragment('#é')),
  anchorCount(TARGETS, '%C3%A9'), anchorCount(TARGETS, 'plain'), anchorCount(TARGETS, '%zz'), linkFragment('#a b')];
const COUNTS = [2, 1, 1, 3, 0, 'a%20b'];

/** A descriptor with no prototype, so a planted Object.prototype.get or set cannot spoil it. @param {object} fields
 * @returns {PropertyDescriptor} */
const data = (fields) => /** @type {PropertyDescriptor} */ ({ __proto__: null, ...fields });

/** Runs `run` with each [target, key, value] planted, and puts every one back whatever happens.
 * @param {[object, PropertyKey, unknown][]} plants @param {() => void} run */
function planted(plants, run) {
  const saved = plants.map(([target, key]) => /** @type {const} */ ([target, key, describe(target, key)]));
  try {
    for (const [target, key, value] of plants) {
      define(target, key, data({ value, configurable: true, writable: true, enumerable: false }));
    }
    run();
  } finally {
    for (const [target, key, had] of saved) {
      delete /** @type {any} */ (target)[key];
      if (had) define(target, key, data(had));
    }
  }
}

/** A replacement that counts its calls and throws. @param {object} target @param {PropertyKey} key
 * @param {{ calls: number }} seen @returns {[object, PropertyKey, unknown]} */
const spy = (target, key, seen) => [target, key, () => { seen.calls++; throw new Error(`${String(key)} ran`); }];

test('a page that replaces built-ins after load changes no fragment or count', () => {
  const seen = { calls: 0 };
  const plants = [
    spy(globalThis, 'URL', seen), spy(URL, 'canParse', seen), spy(URL.prototype, 'hash', seen),
    spy(String.prototype, 'slice', seen), spy(String, 'fromCharCode', seen), spy(Number, 'parseInt', seen),
    spy(RegExp.prototype, 'test', seen), spy(RegExp.prototype, 'exec', seen), spy(Map.prototype, 'get', seen),
    spy(TextEncoder.prototype, 'encode', seen), spy(TextDecoder.prototype, 'decode', seen),
    spy(TYPED, 'subarray', seen), spy(TYPED, 'length', seen), spy(TYPED, 'buffer', seen),
    spy(TYPED, 'byteOffset', seen), spy(Uint8Array.prototype, 'constructor', seen), spy(globalThis, 'Uint8Array',
      seen), spy(globalThis, 'TextEncoder', seen), spy(globalThis, 'TextDecoder', seen),
    spy(Object, 'hasOwn', seen), spy(Reflect, 'apply', seen), spy(Reflect, 'construct', seen),
    spy(Reflect, 'getOwnPropertyDescriptor', seen),
  ];
  planted(plants, () => assert.deepEqual(counts(), COUNTS));
  assert.equal(seen.calls, 0);
  assert.deepEqual(counts(), COUNTS);
});

test('replaced error constructors still leave a real TypeError', () => {
  /** @type {any[]} */ const caught = [];
  planted([[globalThis, 'TypeError', Error]], () => {
    for (const run of [() => linkFragment(/** @type {any} */ (1)), () => linkFragment('http://['),
      () => anchorCount(TARGETS, /** @type {any} */ (1)), () => anchorCount(/** @type {any} */ (null), 'a')]) {
      try { run(); } catch (error) { caught.push(error); }
    }
  });
  assert.deepEqual(caught.map((error) => error.constructor), [TypeError, TypeError, TypeError, TypeError]);
});

test('Object.prototype supplies no get, and a Map is read by its own entries', () => {
  planted([[Object.prototype, 'get', () => 7], [Object.prototype, 'value', () => 7], [Object.prototype, 'fatal',
    true]], () => {
    assert.throws(() => anchorCount(/** @type {any} */ ({}), 'a'), /own data get/u);
    assert.equal(anchorCount(TARGETS, '%C3%A9'), 1);
  });
  const shadowed = new Map([['a', 1]]);
  /** @type {any} */ (shadowed).get = () => 9;
  assert.equal(anchorCount(shadowed, 'a'), 1);
  const own = Object.freeze({ __proto__: null, get: (/** @type {string} */ key) => key === 'é' ? 4 : 'many' });
  assert.equal(anchorCount(/** @type {any} */ (own), '%C3%A9'), 4);
  assert.equal(anchorCount(/** @type {any} */ (own), 'x'), 0);
  let ran = 0;
  const accessor = { get get() { ran++; return () => 1; } };
  assert.throws(() => anchorCount(/** @type {any} */ (accessor), 'a'), /own data get/u);
  assert.equal(ran, 0);
});

test('hostile proxies and values are refused as data with fresh errors, and no coercion runs', () => {
  const trap = new Error('trap');
  const throwing = (/** @type {object} */ target) => new Proxy(target, {
    getOwnPropertyDescriptor() { throw trap; }, getPrototypeOf() { throw trap; }, get() { throw trap; },
  });
  const { proxy, revoke } = Proxy.revocable(new Map(), {});
  revoke();
  /** @param {() => unknown} run @param {RegExp} words */
  const refused = (run, words) => assert.throws(run, (error) => error !== trap && error instanceof TypeError
    && words.test(/** @type {Error} */ (error).message));
  refused(() => anchorCount(throwing(new Map([['a', 1]])), 'a'), /anchor targets/u);
  refused(() => anchorCount(throwing({ get: () => 1 }), 'a'), /anchor targets/u);
  refused(() => anchorCount(proxy, 'a'), /anchor targets/u);
  const get = new Proxy(() => 1, { apply() { throw trap; }, get() { throw trap; } });
  refused(() => anchorCount(/** @type {any} */ ({ get }), 'a'), /anchor targets get must not throw/u);
  refused(() => anchorCount(/** @type {any} */ ({ get() { throw trap; } }), 'a'), /must not throw/u);
  const coerced = /** @type {any} */ ({
    [Symbol.toPrimitive]() { throw trap; }, valueOf() { throw trap; }, toString() { throw trap; },
  });
  refused(() => linkFragment(coerced), /link must be a string/u);
  refused(() => anchorCount(TARGETS, coerced), /fragment must be a string/u);
  refused(() => anchorCount(coerced, 'a'), /anchor targets/u);
});
