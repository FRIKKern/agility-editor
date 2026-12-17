import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageName, isImageBlock, missingAltText } from './image-name.js';
import { shortLabel, withoutStop } from './short-label.js';

const replace = String.prototype.replace;
const trim = String.prototype.trim;

/** Runs `check` with `owner[key]` set to `value`, then puts the member back as it was. */
function patched(owner, key, value, check) {
  const saved = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, configurable: true, enumerable: false });
  try {
    check();
  } finally {
    if (saved) Object.defineProperty(owner, key, saved);
    else delete owner[key];
  }
  assert.equal(Object.getOwnPropertyDescriptor(owner, key)?.value, saved?.value);
}

test('a type, an alt or a decorative mark on Object.prototype is no image or name of one', () => {
  patched(Object.prototype, 'type', 'figure', () => {
    assert.equal(isImageBlock({}), false);
    assert.equal(isImageBlock({ type: 'paragraph' }), false);
  });
  patched(Object.prototype, 'alt', 'Leaked alt', () => {
    assert.equal(imageName({ type: 'figure' }, 'Image'), 'Image');
    assert.equal(imageName({ type: 'figure', child: {}, content: {} }, 'Image'), 'Image');
  });
  patched(Object.prototype, 'decorative', true, () => assert.equal(imageName({ type: 'image' }, 'Image'), 'Image'));
  assert.equal(imageName({ type: 'image', alt: 'Harbour' }, 'Image'), 'Harbour');
});

test('a getter is never run, and its words never name an image', () => {
  let runs = 0;
  const getter = { get() { runs++; return 'figure'; }, enumerable: true };
  assert.equal(isImageBlock(Object.defineProperty({}, 'type', getter)), false);
  const block = { type: 'figure', child: Object.defineProperty({}, 'alt', { ...getter }) };
  Object.defineProperty(block, 'label', getter);
  assert.equal(imageName(block, 'Image'), 'Image');
  assert.equal(runs, 0);
  const hidden = Object.defineProperty({ type: 'figure' }, 'alt', { value: 'Hidden', enumerable: false });
  assert.equal(imageName(hidden, 'Image'), 'Image');
});

test('a proxy whose traps throw, a revoked proxy or no record at all is named by the fallback, never thrown', () => {
  const thrower = new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));
  const { proxy, revoke } = Proxy.revocable({ type: 'figure' }, {});
  revoke();
  for (const block of [thrower, proxy, null, undefined, 7, 'figure', ['figure']]) {
    assert.equal(isImageBlock(block), false);
    assert.equal(imageName(/** @type {any} */ (block), 'Image'), 'Image');
  }
  assert.equal(imageName({ type: 'figure', child: thrower, content: proxy }, 'Image'), 'Image');
});

test('a proxy met as both child and content is read once per key, so it cannot answer two ways', () => {
  const reads = { alt: 0, caption: 0, get: 0 };
  const flipped = (key) => ({ value: `Flipped ${key}`, enumerable: true, configurable: true });
  const flip = (key) => (reads[key]++ === 0 ? undefined : flipped(key));
  const slot = new Proxy({}, {
    get: (_, key) => (reads.get++ === 0 ? undefined : `Got ${String(key)}`),
    getOwnPropertyDescriptor: (_, key) => (key === 'alt' || key === 'caption' ? flip(key) : undefined),
  });
  const block = new Proxy({ type: 'figure', child: slot, content: slot }, {
    get: (target, key) => (key === 'child' && reads.get > 0 ? null : target[key]),
  });
  assert.equal(imageName(block, 'Image'), 'Image');
  assert.deepEqual(reads, { alt: 1, caption: 1, get: 0 });
});

test('a replaced Array, String or RegExp member never decides the name', () => {
  const block = { type: 'figure', alt: '  Harbour   at  dawn  ' };
  patched(Array.prototype, 'find', () => undefined, () => assert.equal(imageName(block, 'Image'), 'Harbour at dawn'));
  patched(String.prototype, 'trim', () => 'Trimmed', () => assert.equal(imageName(block, 'Image'), 'Harbour at dawn'));
  patched(String.prototype, 'replace', () => 'Replaced', () => {
    assert.equal(imageName(block, 'Image'), 'Harbour at dawn');
    assert.equal(missingAltText('A  long   view'), 'Image “A long view” has no alt text');
  });
  patched(RegExp.prototype, 'exec', () => null, () => {
    assert.equal(imageName(block, 'Image'), 'Harbour at dawn');
    assert.equal(imageName({ type: 'figure', alt: ' ​ ', caption: 'Pier' }, 'Image'), 'Pier');
  });
});

test('every white space unit folds and trims as \\s and trim() do, with String replace and trim replaced', () => {
  /** @type {[string, string, string][]} */ const cases = [];
  for (let code = 0; code <= 0xffff; code++) {
    const unit = String.fromCharCode(code);
    const label = `${unit}a${unit}${unit}b${unit}`;
    const folded = Reflect.apply(replace, label, [/\s+/g, ' ']);
    cases.push([label, folded, Reflect.apply(trim, folded, [])]);
  }
  patched(String.prototype, 'replace', () => '', () => patched(String.prototype, 'trim', () => '', () => {
    for (const [label, folded, named] of cases) {
      assert.equal(shortLabel(label), folded);
      assert.equal(imageName({ type: 'figure', alt: label }, ''), named);
    }
  }));
});

test('a label is cut by graphemes with Array.from, slice, join and the segment iterator replaced', () => {
  const iterator = Object.getPrototypeOf(new Intl.Segmenter().segment('')[Symbol.iterator]());
  const cases = [
    [[`${'word '.repeat(12)}end`], `${'word '.repeat(8)}word…`],
    [[`${'x'.repeat(46)}🇳🇴🇳🇴🇳🇴`], `${'x'.repeat(46)}🇳🇴…`],
    [[`A ${'b'.repeat(68)}`], `A ${'b'.repeat(45)}…`],
    [['The Old Library, side entrance', 18], 'The Old Library…'],
    [['Wait... and then the rest of a long line', 10], 'Wait...…'],
    [['x'.repeat(49)], `${'x'.repeat(47)}…`],
    [['x'.repeat(48)], 'x'.repeat(48)],
    [['ab', 1], '…'],
  ];
  const check = () => {
    for (const [args, cut] of cases) assert.equal(Reflect.apply(shortLabel, undefined, args), cut);
  };
  check();
  patched(Array, 'from', () => [], check);
  patched(Array.prototype, 'slice', () => [], check);
  patched(Array.prototype, 'join', () => '', check);
  patched(iterator, 'next', () => ({ done: true, value: undefined }), check);
});

test('a label or name that is not a string is empty, and a max that is no whole number from 1 is 48', () => {
  for (const value of [undefined, null, 7, Symbol('label'), { label: 'x' }]) {
    assert.equal(shortLabel(/** @type {any} */ (value)), '');
    assert.equal(withoutStop(/** @type {any} */ (value)), '');
    assert.equal(missingAltText(/** @type {any} */ (value)), 'An image has no alt text');
  }
  const long = 'x'.repeat(60);
  for (const max of [0, -3, 2.5, Number.NaN, Infinity, Symbol('max'), '10']) {
    assert.equal(shortLabel(long, /** @type {any} */ (max)), `${'x'.repeat(47)}…`);
  }
  patched(String.prototype, 'replace', () => 'Replaced', () => {
    assert.equal(withoutStop('A harbour.'), 'A harbour');
    assert.equal(withoutStop('Wait...'), 'Wait...');
  });
});
