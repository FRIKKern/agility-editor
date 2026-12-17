import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from './m1-page.js';
import { embeddedImageWords } from './embedded-image.js';

const png = createM1Page().blocks.find(({ type }) => type === 'figure').src;
const gif = 'data:image/gif;base64,R0lGODlhAgABAIAAAAAAAP///yH5BAEAAAAALAAAAAACAAEAAAICBAoAOw==';
const icon = 'data:image/x-icon;base64,AAA=';
const sources = [png, ` ${gif} `, icon, 'data:image/svg+xml;utf8,<svg/>', '/media/a.png'];
const words = ['Embedded image (PNG, 360 × 240)', 'Embedded image (GIF, 2 × 1)', 'Embedded image (X-ICON)',
  'Embedded image (SVG)', ''];

/** Fails loudly when called: a replaced member the words must never lean on. */
const replaced = () => { throw new Error('a replaced member was called'); };

/** The words for every source, or the error one of them threw. @returns {string[] | { threw: unknown }} */
function allWords() {
  const out = [];
  try {
    for (let i = 0; i < sources.length; i++) out[i] = embeddedImageWords(sources[i]);
  } catch (error) {
    return { threw: error };
  }
  return out;
}

/** Runs `read` with `key` of `target` replaced by `value` (or deleted when `value` is the `gone` marker), and always
 * puts the original descriptor back, checking it is the same afterwards. */
const gone = Symbol('gone');
function swapped(target, key, value, read) {
  const saved = Object.getOwnPropertyDescriptor(target, key);
  try {
    if (value === gone) delete target[key];
    else {
      const entry = { __proto__: null, value, writable: true, enumerable: false, configurable: true };
      Object.defineProperty(target, key, /** @type {PropertyDescriptor} */ (entry));
    }
    return read();
  } finally {
    if (saved) Object.defineProperty(target, key, saved);
    else delete target[key];
    const now = Object.getOwnPropertyDescriptor(target, key);
    assert.equal(now?.value, saved?.value, `${String(key)} is put back`);
    assert.equal(now?.get, saved?.get, `${String(key)} is put back`);
  }
}

test('a kind is named only by one of its own names, never by Object.prototype', () => {
  assert.equal(embeddedImageWords('data:image/constructor,'), 'Embedded image (CONSTRUCTOR)');
  assert.equal(embeddedImageWords('data:image/Constructor;base64,AAA='), 'Embedded image (CONSTRUCTOR)');
  const planted = swapped(Object.prototype, 'x-icon', 'Hijacked',
    () => swapped(Object.prototype, 'planted', 'Hijacked', () => [embeddedImageWords(icon),
      embeddedImageWords('data:image/planted,')]));
  assert.deepEqual(planted, ['Embedded image (X-ICON)', 'Embedded image (PLANTED)']);
  assert.equal(Object.hasOwn(Object.prototype, 'x-icon'), false);
  assert.equal(Object.hasOwn(Object.prototype, 'planted'), false);
});

test('a PNG header cut short before its height names the kind alone and throws nothing', () => {
  // Signature, IHDR length and type, a width of 48, and two of the height's four bytes: 22 bytes in all.
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
    0, 0, 0, 48, 0, 0]);
  const cut = 'data:image/png;base64,' + bytes.toString('base64');
  assert.equal(cut.length - 'data:image/png;base64,'.length, 32, 'as many characters as a whole header');
  assert.equal(embeddedImageWords(cut), 'Embedded image (PNG)');
  // Base64 may hold spaces, so 16 characters can decode to fewer than a GIF's 10 header bytes.
  assert.equal(embeddedImageWords('data:image/gif;base64,R0lGODlh  AgAB  AAAA'), 'Embedded image (GIF)');
});

test('replaced String members never change the words', () => {
  const keys = ['trim', 'slice', 'toLowerCase', 'toUpperCase', 'charCodeAt', Symbol.iterator];
  for (let i = 0; i < keys.length; i++) {
    assert.deepEqual(swapped(String.prototype, keys[i], replaced, allWords), words, String(keys[i]));
  }
});

test('replaced RegExp members never change the words', () => {
  const keys = ['exec', 'test', Symbol.match];
  for (let i = 0; i < keys.length; i++) {
    assert.deepEqual(swapped(RegExp.prototype, keys[i], replaced, allWords), words, String(keys[i]));
  }
});

test('replaced or missing globals and byte readers never change the words', () => {
  const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
  const cases = [
    [globalThis, 'atob', replaced], [globalThis, 'atob', gone], [Math, 'ceil', replaced],
    [Uint8Array, 'from', replaced], [DataView.prototype, 'getUint32', replaced],
    [DataView.prototype, 'getUint16', replaced], [typedArray, 'buffer', gone],
    [Array.prototype, Symbol.iterator, replaced], [Object, 'hasOwn', replaced], [Reflect, 'apply', replaced],
  ];
  for (let i = 0; i < cases.length; i++) {
    const [target, key, value] = cases[i];
    assert.deepEqual(swapped(target, key, value, allWords), words, `${String(key)} ${value === gone ? 'gone' : ''}`);
  }
  assert.equal(typeof globalThis.atob, 'function');
});
