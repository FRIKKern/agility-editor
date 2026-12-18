import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTypeContract, TYPE_CONTRACTS } from './type-contracts.js';

// Taken before any test plants anything, and used to put every original back.
const defineOwn = Object.defineProperty, describeOwn = Object.getOwnPropertyDescriptor;
const OriginalObjectPrototype = Object.prototype, OriginalArrayPrototype = Array.prototype;
const PROTOTYPE_NAMES = ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf'];
const LOOKED_UP = ['heading', 'divider', 'video', 'section', 'Heading', '', ...PROTOTYPE_NAMES];

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/** What getTypeContract answers for every looked-up name, by the catalog's own fields, read before any planting. */
const expected = LOOKED_UP.map((type) => describeOwn(TYPE_CONTRACTS, type)?.value ?? null);

/** Saves `key` of each owner, runs `plant` then `read`, and always puts every original back.
 * @param {[object, PropertyKey][]} keys @param {() => void} plant @param {() => unknown} read */
function planted(keys, plant, read) {
  const before = keys.map(([owner, key]) => describeOwn(owner, key));
  const length = describeOwn(OriginalArrayPrototype, 'length');
  try {
    plant();
    return read();
  } finally {
    for (let at = keys.length - 1; at >= 0; at -= 1) {
      const [owner, key] = keys[at], saved = before[at];
      if (saved) defineOwn(owner, key, saved);
      else Reflect.deleteProperty(owner, key);
    }
    if (length) defineOwn(OriginalArrayPrototype, 'length', length);
  }
}

test('a replaced Object.hasOwn, Object.getOwnPropertyDescriptor or Reflect.apply changes no lookup', () => {
  const lookups = () => LOOKED_UP.map((type) => getTypeContract(type));
  const always = () => true;
  const fake = () => ({ value: 'planted' });
  const refuse = () => { throw new Error('a replaced built-in ran'); };
  const hasOwn = planted([[Object, 'hasOwn']], () => defineOwn(Object, 'hasOwn', field(always)), lookups);
  const describe = planted([[Object, 'getOwnPropertyDescriptor']],
    () => defineOwn(Object, 'getOwnPropertyDescriptor', field(fake)), lookups);
  const applied = planted([[Reflect, 'apply']], () => defineOwn(Reflect, 'apply', field(refuse)), lookups);
  assert.deepEqual(hasOwn, expected);
  assert.deepEqual(describe, expected);
  assert.deepEqual(applied, expected);
  assert.equal(getTypeContract('toString'), null);
  assert.equal(getTypeContract('heading'), TYPE_CONTRACTS.heading);
});

test('getters planted on Object.prototype and Array.prototype never run during a lookup', () => {
  let hits = 0;
  const trap = { __proto__: null, get() { hits += 1; return 'planted'; }, configurable: true };
  const objectKeys = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable', 'section', 'Heading'];
  const keys = /** @type {[object, PropertyKey][]} */ ([
    ...objectKeys.map((key) => [OriginalObjectPrototype, key]),
    [OriginalArrayPrototype, '0'], [OriginalArrayPrototype, '1'], [OriginalArrayPrototype, '2'],
  ]);
  const plant = () => { for (const [owner, key] of keys) defineOwn(owner, key, trap); };
  const answers = planted(keys, plant, () => LOOKED_UP.map((type) => getTypeContract(type)));
  assert.equal(hits, 0);
  assert.deepEqual(answers, expected);
});

test('a hostile non-string type runs no trap, coercion or getter', () => {
  let hits = 0;
  const count = () => { hits += 1; return 'heading'; };
  const handler = new Proxy({}, { get: () => { hits += 1; return count; } });
  const hostile = [
    new Proxy({}, handler), new Proxy(() => {}, handler),
    { toString: count, valueOf: count, [Symbol.toPrimitive]: count },
    Object.defineProperty({}, 'type', { get: count }), ['heading'], new String('heading'),
  ];
  const answers = hostile.map((type) => getTypeContract(type));
  assert.equal(hits, 0);
  assert.deepEqual(answers, hostile.map(() => null));
});

test('the catalog keeps its shape: frozen, sorted, own data fields on a plain object', () => {
  assert.equal(Object.getPrototypeOf(TYPE_CONTRACTS), OriginalObjectPrototype);
  assert.ok(Object.isFrozen(TYPE_CONTRACTS));
  const types = Object.keys(TYPE_CONTRACTS);
  assert.equal(types.length, 30);
  assert.deepEqual(types, types.toSorted());
  for (const type of types) {
    const slot = describeOwn(TYPE_CONTRACTS, type);
    assert.ok(slot && 'value' in slot && slot.enumerable && !slot.writable && !slot.configurable, type);
    assert.equal(Object.getPrototypeOf(slot.value), OriginalObjectPrototype, type);
    assert.strictEqual(getTypeContract(type), slot.value, type);
  }
});
