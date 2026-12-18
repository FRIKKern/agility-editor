import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isFieldPath, matches, pointAt, shortWords, slugBase } from './anchor-text.js';

const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
/** A saved descriptor with no prototype, so a planted Object.prototype.get cannot spoil putting it back.
 * @param {object} owner @param {PropertyKey} key */
const saved = (owner, key) => {
  const entry = describe(owner, key);
  return entry && /** @type {PropertyDescriptor} */ ({ __proto__: null, ...entry });
};
const ARRAY_LENGTH = /** @type {PropertyDescriptor} */ (saved(Array.prototype, 'length'));

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/** A value whose every conversion and every trap is counted: none of them may run. */
function hostile() {
  const ran = { count: 0 };
  const object = { toString: () => { ran.count += 1; return 'x'; }, valueOf: () => { ran.count += 1; return 1; } };
  const trap = () => { ran.count += 1; return undefined; };
  const proxy = new Proxy({}, { get: trap, getOwnPropertyDescriptor: trap, has: () => { ran.count += 1; return false; },
    ownKeys: () => { ran.count += 1; return []; }, getPrototypeOf: () => { ran.count += 1; return null; } });
  return { ran, object, proxy };
}

/** Every answer the rules give, one list per call. */
const answers = () => [slugBase('Café & Crème — Øl!', 61), slugBase('ab cd', 3), shortWords('  spaced\t\n out  '),
  shortWords(`${'y'.repeat(30)} ${'z'.repeat(30)}`), isFieldPath('a.b'), isFieldPath('a.__proto__'),
  pointAt('a😀b', 1), matches(/^a/, 'abc'), matches(/^b/, 'abc')];

/**
 * Runs `read` with each [owner, key, entry] planted, and always puts the originals back, Array.prototype's length
 * too. The originals are saved before the planting, and the planting happens inside the try. Nothing is asserted
 * while a plant stands.
 * @param {[object, PropertyKey, PropertyDescriptor][]} plants @param {() => unknown} read
 */
function planted(plants, read) {
  const before = plants.map(([owner, key]) => saved(owner, key));
  try {
    for (const [owner, key, entry] of plants) define(owner, key, entry);
    return read();
  } finally {
    for (let at = plants.length - 1; at >= 0; at -= 1) {
      const [owner, key] = plants[at];
      if (before[at]) define(owner, key, before[at]);
      else delete owner[key];
    }
    define(Array.prototype, 'length', ARRAY_LENGTH);
  }
}

test('text that is not a string gets the empty answer, and none of its conversions or traps run', () => {
  const { ran, object, proxy } = hostile();
  const got = [slugBase(object, 61), slugBase(proxy, 61), shortWords(object), shortWords(proxy),
    pointAt(object, 0), pointAt(proxy, 0), matches(/x/, object), matches(/x/, proxy), isFieldPath(object)];
  assert.deepEqual(got, ['', '', '', '', '', '', false, false, false]);
  assert.equal(ran.count, 0);
});

test('a length or index that is not a number is never turned into one', () => {
  const { ran, object, proxy } = hostile();
  const got = [slugBase('Harbour notes', object), slugBase('Harbour notes', proxy), pointAt('abc', object),
    pointAt('abc', proxy), pointAt('abc', 1.5), pointAt('abc', -1), pointAt('abc', 2 ** 53), pointAt('abc', 9)];
  assert.deepEqual(got, ['', '', '', '', '', '', '', '']);
  assert.equal(ran.count, 0);
  assert.deepEqual([slugBase('Harbour notes'), slugBase('Harbour notes', 7), pointAt('a😀b', 1), pointAt('abc', 2)],
    ['harbour-notes', 'harbour', '😀', 'c']);
});

test('a pattern that is not a plain RegExp matches nothing and runs none of its members', () => {
  const { ran, object, proxy } = hostile();
  const lazy = /a/;
  lazy.lastIndex = /** @type {number} */ (/** @type {unknown} */ (object));
  const wrapped = new Proxy(/a/, { get: () => { ran.count += 1; return undefined; },
    getOwnPropertyDescriptor: () => { ran.count += 1; return undefined; } });
  const fake = { exec: () => { ran.count += 1; return ['a']; }, lastIndex: 0, source: 'a' };
  const got = [matches(lazy, 'a'), matches(wrapped, 'a'), matches(proxy, 'a'), matches(fake, 'a'),
    matches(Object.create(/a/), 'a'), matches(RegExp.prototype, 'a'), matches(null, 'a'), matches('a', 'a')];
  assert.deepEqual(got, [false, false, false, false, false, false, false, false]);
  assert.equal(ran.count, 0);
  class Named extends RegExp {}
  assert.deepEqual([matches(/a/, 'a'), matches(/b/, 'a'), matches(new Named('a'), 'cat')], [true, false, true]);
});

test('RegExp.prototype with a numeric lastIndex of its own matches nothing and throws nothing', () => {
  const got = planted([[RegExp.prototype, 'lastIndex', field(0)]], () => {
    try {
      return [matches(RegExp.prototype, 'a'), matches(RegExp.prototype, '')];
    } catch (error) {
      return error;
    }
  });
  assert.deepEqual(got, [false, false]);
  assert.equal(Object.hasOwn(RegExp.prototype, 'lastIndex'), false);
});

test('replaced built-ins and a polluted Object.prototype change no answer', () => {
  const expected = answers();
  const boom = () => { throw new Error('planted'); };
  const got = planted([[Object.prototype, 'value', field(7)], [Object.prototype, 'segment', field('planted')],
    [Object.prototype, 'get', field(boom)], [Object, 'getOwnPropertyDescriptor', field(boom)],
    [Number, 'isSafeInteger', field(() => false)], [Reflect, 'apply', field(boom)],
    [RegExp.prototype, 'exec', field(() => null)], [String.prototype, 'slice', field(() => 'planted')],
    [String.prototype, 'normalize', field(() => 'planted')], [String.prototype, 'toLowerCase', field(() => 'P')],
    [String.prototype, 'charCodeAt', field(() => 0)], [Intl.Segmenter.prototype, 'segment', field(boom)]],
  answers);
  assert.deepEqual(got, expected);
  assert.deepEqual(expected, ['cafe-creme-øl', 'ab', ' spaced out ', `${'y'.repeat(30)}…`, true, false, '😀', true,
    false]);
});
