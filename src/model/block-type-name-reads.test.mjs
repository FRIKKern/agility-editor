import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import * as typed from './block-type-name.js';

// Hostile input is the point, so the declared types do not apply here.
const { fieldTypeName, typeName } = /** @type {any} */ (typed);
// Taken here, so a test that replaces the global Object can still write its answers and put the global back.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;

/** Block types and field types: named ones, types of words, refused ones and prototype names. */
const TYPES = [
  'paragraph', 'figure', 'image', 'list', 'video', 'rich-text', 'two_words', 'Mixed-Case_9', 'x', 'a1-b2_c3',
  'pullquote', '', '-lead', 'trail-', 'two--dashes', '9lives', 'café', 'has space', 'toString', '__proto__',
  'constructor', 'hasOwnProperty', 'string', 'text', 'portableDoc', 'url', 'boolean', 'number', 'date',
];

/** Each type named as a block type and as a field type, as plain data. */
function run() {
  const out = [];
  for (let i = 0; i < TYPES.length; i += 1) {
    define(out, i, /** @type {PropertyDescriptor} */ ({ __proto__: null,
      value: [typeName(TYPES[i]), fieldTypeName(TYPES[i])], writable: true, enumerable: true, configurable: true }));
  }
  return out;
}

const CLEAN = run();

/** Calls `body`, answering what it threw as `{ threw }`, so a test can assert it never throws.
 * @param {() => any} body */
const attempt = (body) => { try { return body(); } catch (error) { return { threw: String(error) }; } };

/** Data descriptors for each of `values`. @param {any} values */
function data(values) {
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const descriptors = {};
  for (const key of Reflect.ownKeys(values)) {
    descriptors[/** @type {any} */ (key)] = /** @type {PropertyDescriptor} */
      ({ __proto__: null, value: values[key], writable: true, enumerable: false, configurable: true });
  }
  return descriptors;
}

/** Runs `body` with each of `descriptors` planted on its object, then puts back what they replaced. The original
 * descriptors are saved before the `try`, every plant happens inside it, and `finally` restores them all.
 * @param {[any, Record<PropertyKey, PropertyDescriptor>][]} plants @param {() => any} body */
function planted(plants, body) {
  const length = { __proto__: null, ...describe(Array.prototype, 'length') };
  /** @type {any[]} */ const targets = [], keys = [], adds = [], before = [];
  for (const [target, descriptors] of plants) {
    for (const key of Reflect.ownKeys(descriptors)) {
      targets.push(target);
      keys.push(key);
      adds.push({ __proto__: null, ...descriptors[/** @type {any} */ (key)] });
      const was = describe(target, key);
      before.push(was && { __proto__: null, ...was });
    }
  }
  const count = targets.length;
  let result;
  try {
    for (let i = 0; i < count; i += 1) define(targets[i], keys[i], adds[i]);
    result = attempt(body);
  } finally {
    for (let i = count - 1; i >= 0; i -= 1) {
      delete targets[i][keys[i]];
      if (before[i]) define(targets[i], keys[i], before[i]);
    }
    define(Array.prototype, 'length', /** @type {PropertyDescriptor} */ (length));
  }
  equal(Array.prototype.length, 0);
  return result;
}

test('the clean answers are the module\'s own', () => {
  /** @param {string} type */
  const at = (type) => CLEAN[TYPES.indexOf(type)];
  deepEqual(at('figure'), ['Image', 'figure']);
  deepEqual(at('rich-text'), ['Rich text', 'rich-text']);
  deepEqual(at('two_words'), ['Two words', 'two_words']);
  deepEqual(at('Mixed-Case_9'), ['Mixed case 9', 'Mixed-Case_9']);
  deepEqual(at('x'), ['X', 'x']);
  deepEqual(at('trail-'), ['Block', 'trail-']);
  deepEqual(at('café'), ['Block', 'café']);
  deepEqual(at('toString'), ['Tostring', 'toString']);
  deepEqual(at('__proto__'), ['Block', '__proto__']);
  deepEqual(at('string'), ['String', 'Text']);
  deepEqual(at('portableDoc'), ['Portabledoc', 'Rich text']);
});

test('a replaced Object.hasOwn names no type and finds no field type', () => {
  deepEqual(planted([[Object, data({ hasOwn: () => false })]], run), CLEAN);
  deepEqual(planted([[Object, data({ hasOwn: () => true })]], run), CLEAN);
});

test('a global Object that throws when read, or is replaced, names every type as before', () => {
  const thrower = () => { throw new Error('planted'); };
  deepEqual(planted([[globalThis, { Object: { get: thrower, set: thrower, enumerable: false, configurable: true } }]],
    run), CLEAN);
  deepEqual(planted([[globalThis, data({ Object: { hasOwn: () => true } })]], run), CLEAN);
});

test('replaced RegExp members match and replace nothing', () => {
  const thrower = () => { throw new Error('planted'); };
  deepEqual(planted([[RegExp.prototype, data({ exec: () => null, test: () => false, [Symbol.replace]: () => 'P',
    [Symbol.match]: thrower })]], run), CLEAN);
  deepEqual(planted([[RegExp.prototype, data({ exec: thrower, test: () => true })]], run), CLEAN);
});

test('replaced String members change no word or case', () => {
  deepEqual(planted([[String.prototype, data({ replace: () => 'planted', replaceAll: () => 'planted',
    toLowerCase: () => 'planted', toUpperCase: () => 'PLANTED', slice: () => 'planted', substring: () => 'planted',
    charAt: () => 'Q', at: () => 'Q', [Symbol.iterator]: function* () { yield 'x'; } })]], run), CLEAN);
});

test('a type that is not a string runs no toString and throws nothing, even as a revoked or hostile proxy', () => {
  let ran = 0;
  const coercing = { toString() { ran += 1; return 'string'; }, [Symbol.toPrimitive]() { ran += 1; return 'string'; } };
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const thrower = () => { throw new Error('planted'); };
  const hostile = new Proxy({}, { get: thrower, getOwnPropertyDescriptor: thrower, ownKeys: thrower, has: thrower,
    getPrototypeOf: thrower });
  const sym = Symbol('string');
  for (const value of [coercing, revoked, hostile, sym, 5, null, undefined, ['string']]) {
    equal(attempt(() => typeName(value)), 'Block');
    equal(attempt(() => fieldTypeName(value)), value);
  }
  equal(ran, 0);
});
