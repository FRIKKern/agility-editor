import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeMailMarkup } from './mail-sanitize.js';
import { MAX_VISITS } from './mail-sanitize-read.js';

/** @typedef {{ html: string, findings: readonly unknown[], ok: boolean }} Result */
const clean = /** @type {(input: unknown, options?: unknown) => Result} */ (sanitizeMailMarkup);
const define = Object.defineProperty;
const HTML = '<a href="https://evil.invalid/x">Read</a><img src="https://evil.invalid/i.png" alt="Item">';
const PLAIN = clean(HTML);
const REFUSED = { html: '', removed: 0, ok: false, findings: [
  { code: 'mail-options', path: 'options', message: 'Expected options as plain readable data' }] };
const runs = { count: 0 };
const getter = () => ({ get() { runs.count++; return []; } });
const SYMBOL = Symbol('hidden');
/** Options with `value` at a symbol key, and at a non-enumerable string key. @param {PropertyDescriptor} entry */
const hiddenAt = (entry) => [define({}, SYMBOL, { enumerable: true, ...entry }),
  define({}, 'extra', { enumerable: false, ...entry })];

test('a non-enumerable allowlist is respected as a plain one is', () => {
  for (const key of ['allowedLinkOrigins', 'allowedAssetOrigins']) {
    const hidden = clean(HTML, define({}, key, { value: [], enumerable: false }));
    assert.deepEqual(hidden, clean(HTML, { [key]: [] }), key);
    assert.equal(hidden.ok, false, key);
  }
  const both = clean(HTML, define(define({}, 'allowedLinkOrigins', { value: [] }), 'allowedAssetOrigins',
    { value: [] }));
  assert.equal(both.html, '<a>Read</a><img alt="Item">');
});

test('a getter at a symbol or non-enumerable key never runs, and the call keeps nothing', () => {
  for (const options of hiddenAt(getter())) assert.deepEqual(clean(HTML, options), REFUSED);
  assert.equal(runs.count, 0);
});

test('a function at a symbol or non-enumerable key is refused', () => {
  for (const options of hiddenAt({ value: () => [] })) assert.deepEqual(clean(HTML, options), REFUSED);
});

test('a cycle through a symbol or non-enumerable key is refused', () => {
  for (const options of hiddenAt({ value: undefined, writable: true })) {
    const keys = Reflect.ownKeys(options);
    define(options, keys[0], { value: options });
    assert.deepEqual(clean(HTML, options), REFUSED);
  }
});

test('a deep chain through symbol or non-enumerable keys is refused, never a stack overflow', () => {
  for (const hide of [(/** @type {unknown} */ v) => define({}, SYMBOL, { value: v, enumerable: true }),
    (/** @type {unknown} */ v) => define({}, 'next', { value: v, enumerable: false })]) {
    let chain = /** @type {unknown} */ (1);
    for (let i = 0; i < 5000; i++) chain = hide(chain);
    assert.deepEqual(clean(HTML, chain), REFUSED);
  }
});

test('plain data at a symbol or non-enumerable key is read and changes nothing', () => {
  for (const options of hiddenAt({ value: 'note' })) assert.deepEqual(clean(HTML, options), PLAIN);
});

test('the markup is charged to the call\'s budget as one visit', () => {
  // { list } costs one visit, one key, then the list: one visit, n + 1 keys and n items, 2n + 4 in all;
  // the markup's visit makes 2n + 5.
  const n = MAX_VISITS / 2 - 2;
  assert.deepEqual(clean(HTML, { list: new Array(n - 1).fill(0) }), PLAIN);
  assert.deepEqual(clean(HTML, { list: new Array(n).fill(0) }), REFUSED);
  assert.deepEqual(clean({ toString: () => HTML }, { list: new Array(n - 1).fill(0) }).html, '');
});
