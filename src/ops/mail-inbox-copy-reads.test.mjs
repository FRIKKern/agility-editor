import { deepEqual, equal, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { budget, preheaderHtml, spacer } from './mail-inbox-copy.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys;
const protoOf = Object.getPrototypeOf, SavedTypeError = TypeError;

/** Runs `body` with `keys` planted on `owner`, then puts back what they replaced. @param {any} owner
 * @param {Record<PropertyKey, unknown>} keys @param {() => void} body */
function planted(owner, keys, body) {
  const names = ownKeys(keys), before = names.map((name) => describe(owner, name));
  try {
    for (const name of names) define(owner, name, { value: keys[name], writable: true, configurable: true });
    body();
  } finally {
    names.forEach((name, i) => {
      delete owner[name];
      const saved = before[i];
      if (saved) define(owner, name, saved);
    });
  }
}

// Taken before any test plants anything, so every planted member is put back with what was there.

const OPEN = '<div style="display: none; max-height: 0; overflow: hidden; mso-hide: all;" dir="auto">';
const SPACER = '&zwnj;&nbsp;';
const FAMILY = '\u{1f469}‍\u{1f469}‍\u{1f467}';

/** Every result the module gives for a fixed set of inputs, read while whatever is planted is in place. */
const results = () => [
  budget(`Harbour notes ${FAMILY} é`, 15), budget('', 3), budget('abc', 0), budget('ab', 5),
  preheaderHtml('<a & "b" \'c\'>\r\ud800', 2), preheaderHtml('', 0), preheaderHtml('plain', 1), spacer(3),
];
const EXPECTED = [
  { text: `Harbour notes ${FAMILY}`, graphemes: 15, sourceGraphemes: 17, limit: 15 },
  { text: '', graphemes: 0, sourceGraphemes: 0, limit: 3 },
  { text: '', graphemes: 0, sourceGraphemes: 3, limit: 0 },
  { text: 'ab', graphemes: 2, sourceGraphemes: 2, limit: 5 },
  `${OPEN}&lt;a &amp; &quot;b&quot; &#39;c&#39;&gt;&#13;�${SPACER}${SPACER}</div>`,
  `${OPEN}</div>`, `${OPEN}plain${SPACER}</div>`, { count: 3, placement: 'after-preheader' },
];

test('budgets and the preheader read as before', () => {
  deepEqual(results(), EXPECTED);
});

test('a character, index or step field planted on a prototype never supplies a reference or a cut', () => {
  /** @type {unknown} */ let got;
  planted(Object.prototype, { '<': 'leak', a: 'leak', p: 'leak', 0: 'leak', done: true, index: 1, value: 0 }, () => {
    planted(String.prototype, { 0: 'leak', 1: 'leak' }, () => { got = results(); });
  });
  deepEqual(got, EXPECTED);
});

test('a text, limit or count that is not of its type is refused before any of it is read or coerced', () => {
  let ran = 0;
  const trap = () => { ran += 1; throw new Error('trap'); };
  const hostile = new Proxy({}, {
    get: trap, has: trap, ownKeys: trap, getOwnPropertyDescriptor: trap, getPrototypeOf: trap, apply: trap,
  });
  const coerced = { toString: trap, valueOf: trap, toWellFormed: trap, [Symbol.toPrimitive]: trap };
  for (const value of [hostile, coerced, 5n, null, undefined, true, Symbol('s'), ['x'], { length: 1, 0: 'x' }]) {
    const odd = /** @type {any} */ (value);
    throws(() => budget(odd, 3), SavedTypeError);
    throws(() => budget('abc', odd), SavedTypeError);
    throws(() => preheaderHtml(odd, 1), SavedTypeError);
    throws(() => preheaderHtml('abc', odd), SavedTypeError);
  }
  equal(ran, 0);
});
