import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const SavedTypeError = TypeError;

/** Runs `body` with `keys` planted on `owner`, then puts back what they replaced. @param {any} owner
 * @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = names.map((name) => describe(owner, name));
  const length = describe(Array.prototype, 'length');
  try {
    for (const name of names) define(owner, name, { value: keys[name], writable: true, configurable: true });
    body();
  } finally {
    names.forEach((name, i) => {
      delete owner[name];
      const saved = before[i];
      if (saved) define(owner, name, saved);
    });
    if (length) define(Array.prototype, 'length', length);
  }
}

const CASES = [
  ['', ''], ['plain words', 'plain words'], ['&amp;', '&'], ['&AMP;&lt;b&gt;', '&<b>'],
  ['&ThickSpace;', '\u205f\u200a'], ['&#65;&#x42;&#X43;', 'ABC'], ['&#0000065;', 'A'],
  ['&#x80;&#128;&#x9f;', '\u20ac\u20ac\u0178'], ['&#x81;', '\u0081'], ['&#x1F600;', '\u{1f600}'],
  ['&#0;', '\ufffd'], ['&#xd800;', '\ufffd'], ['&#1114112;', '\ufffd'], ['&#99999999999999999999999;', '\ufffd'],
  ['&foo; &amp &#x; &;', '&foo; &amp &#x; &;'], ['a&amp;b&amp;c', 'a&b&c'], ['&amp;amp;', '&amp;'],
];

test('valid references decode as before, and text around them is kept', () => {
  for (const [input, output] of CASES) equal(decode(input), output, input);
  equal(new RegExp(ATTRIBUTE_REFERENCE).test('&nbsp;'), true);
  equal(new RegExp(ATTRIBUTE_REFERENCE).test('&constructor;'), false);
});

test('a replaced String, RegExp, Number, Map or Array member changes no decoded reference', () => {
  const thrower = () => { throw new Error('planted'); };
  const owners = [
    [String.prototype, { replace: thrower, replaceAll: thrower, slice: thrower, substring: thrower }],
    [RegExp.prototype, { exec: thrower, [Symbol.replace]: thrower, test: thrower }],
    [Number, { parseInt: thrower }], [String, { fromCodePoint: thrower }],
    [Map.prototype, { get: thrower, has: thrower }], [Array.prototype, { join: thrower }],
  ];
  for (const [owner, keys] of owners) {
    planted(owner, /** @type {Record<PropertyKey, unknown>} */ (keys), () => {
      for (const [input, output] of CASES) equal(decode(input), output, input);
    });
  }
});

test('a name or index planted on a prototype never supplies a decoded reference', () => {
  planted(Object.prototype, { amp: 'leak', constructor: 'leak', 0: 'leak', index: 99 }, () => {
    planted(Array.prototype, { 0: 'leak', index: 99 }, () => {
      for (const [input, output] of CASES) equal(decode(input), output, input);
    });
  });
});

test('a value that is not a string is refused before any of it is read or coerced', () => {
  let ran = 0;
  const trap = () => { ran += 1; throw new Error('trap'); };
  const hostile = new Proxy({}, { get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, apply: trap });
  const coerced = { replace: trap, toString: trap, valueOf: trap, [Symbol.toPrimitive]: trap };
  const values = [hostile, coerced, 5, null, undefined, true, Symbol('s'), ['&amp;'], { length: 1, 0: '&amp;' }];
  for (const value of values) throws(() => decode(/** @type {any} */ (value)), SavedTypeError);
  equal(ran, 0);
});

test('a replaced TypeError is not what a refusal throws', () => {
  class Planted extends Error {}
  const saved = describe(globalThis, 'TypeError');
  try {
    define(globalThis, 'TypeError', { value: Planted, writable: true, configurable: true });
    /** @type {unknown} */ let caught;
    try { decode(/** @type {any} */ (7)); } catch (error) { caught = error; }
    ok(caught instanceof SavedTypeError);
    ok(!(caught instanceof Planted));
  } finally {
    if (saved) define(globalThis, 'TypeError', saved);
  }
});

test('a long run of references decodes in one pass, each reference once', () => {
  const run = '&amp;'.repeat(10000) + 'tail';
  equal(decode(run), '&'.repeat(10000) + 'tail');
  deepEqual([decode('&lt;&lt;'), decode('&lt;&lt;')], ['<<', '<<']);
});
