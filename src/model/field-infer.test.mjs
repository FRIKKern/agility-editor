import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptsFieldValue, fieldPath } from './binding.js';
import { coerceFieldValue, generateFieldKey, inferFieldType } from './field-infer.js';

/** @typedef {import('./binding.js').FieldSchema['type']} FieldType */

const docValue = { blocks: [{ type: 'text', text: 'An article' }] };
const imageValue = { src: '/assets/banner.png', alt: 'A mountain' };
const unsafeUrls = [
  'javascript:alert(1)', '  JaVaScRiPt:alert(1)  ', 'java\tscript:alert(1)',
  'data:text/html,<script>alert(1)</script>', 'data:image/svg+xml;base64,abc', 'vbscript:msgbox(1)',
  'file:///note.txt', 'blob:https://site.invalid/a', 'ftp://site.invalid/a', '//site.invalid/path',
  '/\\site.invalid/path', 'https://user:pass@site.invalid/path', 'https:///site.invalid', 'https://?query',
  'https://site.invalid/a\nb', 'https://site.invalid/%00',
];

/** @param {() => unknown} run @param {string} code */
function refuses(run, code) {
  assert.throws(run, { name: 'TypeError', code });
}

test('infers canonical schema types from primitives and structured inline values', () => {
  const cases = [
    [0, 'number'], [-1.25, 'number'], [' +.25e2 ', 'number'], ['-0', 'number'],
    [false, 'boolean'], [true, 'boolean'], [' FaLsE ', 'boolean'], ['TRUE', 'boolean'],
    ['A headline', 'text'], ['Heading: a note', 'text'], ['Pick asset.png', 'text'], ['0x10', 'text'],
    [docValue, 'portableDoc'], [imageValue, 'image'],
    ['HTTPS://site.invalid/deal?q=1', 'url'], ['/offer', 'url'], ['../offer', 'url'],
    ['#offer', 'url'], ['?offer=1', 'url'], ['mailto:help', 'url'], ['tel:+12025550101', 'url'],
    ['https://site.invalid/icon.JPEG?rev=2#asset', 'image'], ['/icon.svg', 'image'], ['assets/icon.png', 'image'],
  ];
  for (const [sample, type] of cases) assert.equal(inferFieldType(sample), type);
});

test('uses labels for blank samples and as a media hint when a URL has no extension', () => {
  const cases = [
    ['Main Website', 'url'], ['headerURL', 'url'], ['Article Image', 'image'], ['Author Avatar', 'image'],
    ['Unit Price', 'number'], ['itemCount', 'number'], ['Is featured', 'boolean'], ['hasInventory', 'boolean'],
    ['Rich Text', 'portableDoc'], ['portableDoc', 'portableDoc'], ['Short String', 'string'], ['Story', 'text'],
  ];
  for (const [label, type] of cases) {
    for (const blank of [undefined, null, '', '  \r\n']) assert.equal(inferFieldType(blank, label), type);
  }
  assert.equal(inferFieldType(), 'text');
  assert.equal(inferFieldType('https://site.invalid/asset/7', 'Cover image'), 'image');
  assert.equal(inferFieldType('mailto:asset.png', 'Cover image'), 'url');
  assert.equal(inferFieldType(false, 'Price'), 'boolean');
  assert.equal(inferFieldType('A note', 'Count'), 'text');
});

test('refuses invalid samples before suggesting a type', () => {
  for (const value of unsafeUrls) refuses(() => inferFieldType(value), 'field-url');
  for (const value of [NaN, Infinity, -Infinity, '1e500', 'NaN', '-Infinity', [], {}, { blocks: {} }]) {
    refuses(() => inferFieldType(value), 'field-value');
  }
  refuses(() => inferFieldType({ src: 'javascript:alert(1)' }), 'field-url');
  refuses(() => inferFieldType({ blocks: [{ href: 'data:text/html,bad' }] }), 'field-url');
});

test('generates camelCase doc paths from labels and accented text', () => {
  const cases = [
    ['Hero headline!', 'doc.heroHeadline'], [' heroHeadline ', 'doc.heroHeadline'],
    ['HTTP Status URL', 'doc.httpStatusUrl'], ['HTTPStatusURL', 'doc.httpStatusUrl'],
    [' Cover_Photo-file ', 'doc.coverPhotoFile'], ['Café Média.Title', 'doc.cafeMedia.title'],
    ['doc.Café Média.Title', 'doc.cafeMedia.title'], ['DOC .Product 24.CTA URL', 'doc.product24.ctaUrl'],
    ['24 hour count', 'doc.field24HourCount'], ['商品', 'doc.field'], ['', 'doc.field'], ['?!', 'doc.field'],
  ];
  for (const [label, key] of cases) {
    const generated = generateFieldKey(label);
    assert.equal(generated, key);
    assert.deepEqual(fieldPath(generated), key.split('.'));
  }
});

test('allocates the first free suffix across equivalent labels', () => {
  const occupied = new Set(['heroTitle', 'doc.heroTitle2', 'doc.heroTitle4', 'doc.heroTitleText']);
  const snapshot = [...occupied];
  assert.equal(generateFieldKey('Hero title', occupied), 'doc.heroTitle3');
  assert.equal(generateFieldKey('Hero_Title', occupied), 'doc.heroTitle3');
  assert.deepEqual([...occupied], snapshot);
  occupied.add(generateFieldKey('Hero title', occupied));
  assert.equal(generateFieldKey('Hero Title', occupied), 'doc.heroTitle5');
});

test('avoids conflicts with parent or child keys and preserves unoccupied siblings', () => {
  const occupied = Object.freeze(['doc.story', 'story2.heading', 'doc.story2.heading2.caption', 'other.title']);
  assert.equal(generateFieldKey('Story.Heading', occupied), 'doc.story2.heading3');
  assert.equal(generateFieldKey('Story.Summary', occupied), 'doc.story2.summary');
  assert.equal(generateFieldKey('Story', occupied), 'doc.story3');
  assert.equal(generateFieldKey('Other.Body', occupied), 'doc.other.body');
  assert.equal(generateFieldKey('Other', occupied), 'doc.other2');
  assert.equal(generateFieldKey('Storybook', occupied), 'doc.storybook');
  assert.equal(generateFieldKey('Other.Title.Caption', occupied), 'doc.other.title2.caption');
});

test('refuses reserved segments before and after normalization', () => {
  const labels = [
    '__proto__', 'constructor', 'prototype', 'doc.__proto__.part', 'Doc.Constructor', 'article.PROTOTYPE',
    'article.__proto__', 'CONSTRUCTOR', 'Ｃｏｎｓｔｒｕｃｔｏｒ',
    '_constructor_', 'proto type',
  ];
  for (const label of labels) refuses(() => generateFieldKey(label), 'field-name');
  for (const path of ['doc.__proto__.x', 'constructor', 'doc.prototype', 'doc.Prototype', 'doc..x']) {
    refuses(() => generateFieldKey('Title', [path]), 'field-name');
  }
});

test('rejects empty dotted segments and field labels with unsafe control characters', () => {
  for (const label of ['.title', 'title.', 'doc.', 'doc..title', 'a. .b', 'Title\x1b']) {
    refuses(() => generateFieldKey(label), 'field-name');
  }
  refuses(() => generateFieldKey('Title', 'title'), 'field-name');
});

const surfaces = /** @type {const} */ (['web', 'email', 'tui']);
/** @type {[FieldType, unknown, unknown][]} */
const conversions = [
  ['string', '  A note  ', '  A note  '], ['string', false, 'false'], ['text', 0, '0'],
  ['text', '<em>text</em>\r\n\tNext', '<em>text</em>\r\n\tNext'], ['text', '', ''],
  ['number', ' +2.5e1 ', 25], ['number', -0, 0], ['number', ' -.0 ', 0], ['number', '08', 8],
  ['number', 1e308, 1e308], ['boolean', ' FaLsE ', false], ['boolean', 'TRUE', true], ['boolean', false, false],
  ['url', '  https://site.invalid/offer?a=1&b=2  ', 'https://site.invalid/offer?a=1&b=2'],
  ['url', '/offer', '/offer'], ['url', './offer', './offer'], ['url', '../offer', '../offer'],
  ['url', '#offer', '#offer'], ['url', '?offer=1', '?offer=1'],
  ['url', 'mailto:help?subject=A%20note', 'mailto:help?subject=A%20note'],
  ['url', 'tel:+12025550101', 'tel:+12025550101'],
  ['image', ' assets/banner.png ', 'assets/banner.png'], ['image', imageValue, imageValue],
  ['image', { src: ' /banner.png ', alt: 'Landscape' }, { src: '/banner.png', alt: 'Landscape' }],
  ['portableDoc', 'An article', docValue], ['portableDoc', docValue, docValue],
  ['portableDoc', { blocks: [] }, { blocks: [] }],
];

for (const surface of surfaces) {
  test(`${surface} returns canonical field values accepted by the binding model`, () => {
    for (const [type, input, expected] of conversions) {
      const value = coerceFieldValue(type, input, surface);
      assert.deepEqual(value, expected);
      assert.equal(acceptsFieldValue(type, value), true);
    }
  });

  test(`${surface} rejects unsafe links and media, including URLs inside structured values`, () => {
    for (const value of unsafeUrls) {
      refuses(() => coerceFieldValue('url', value, surface), 'field-url');
      refuses(() => coerceFieldValue('image', value, surface), 'field-url');
      refuses(() => coerceFieldValue('image', { src: value }, surface), 'field-url');
      refuses(() => coerceFieldValue('portableDoc', { blocks: [{ href: value }] }, surface), 'field-url');
    }
    for (const value of ['', ' ', 'mailto:', 'tel:', 'mailto:?subject=x', 'mailto:help?x=%0D%0A', 'a b', 'a:b']) {
      refuses(() => coerceFieldValue('url', value, surface), 'field-url');
    }
    refuses(() => coerceFieldValue('image', 'mailto:help', surface), 'field-url');
    refuses(() => coerceFieldValue('image', '#asset', surface), 'field-url');
  });

  test(`${surface} rejects invalid scalars and terminal control sequences`, () => {
    for (const value of [NaN, Infinity, -Infinity, '1e309', 'Infinity', 'NaN', '', ' ', '0x2', '2px', true, null]) {
      refuses(() => coerceFieldValue('number', value, surface), 'field-value');
    }
    for (const value of ['yes', '1', 0, '', null, {}]) {
      refuses(() => coerceFieldValue('boolean', value, surface), 'field-value');
    }
    for (const value of [Infinity, -Infinity, NaN, null, {}, 'a\x1b[2J', 'a\x9b2J', 'a\x00b', 'a\x07b']) {
      refuses(() => coerceFieldValue('text', value, surface), 'field-value');
    }
    refuses(() => coerceFieldValue('image', { src: '/asset.png', alt: 'a\x1b[2J' }, surface), 'field-value');
  });
}

test('copies image metadata and document blocks without mutating the original', () => {
  const block = Object.freeze({ type: 'link', href: ' /offer ', content: Object.freeze(['Details']) });
  const rich = Object.freeze({ blocks: Object.freeze([block]) });
  const value = coerceFieldValue('portableDoc', rich);
  assert.deepEqual(value, { blocks: [{ ...block, href: '/offer' }] });
  assert.notEqual(value, rich);
  assert.notEqual(value['blocks'][0], block);
  assert.notEqual(value['blocks'][0].content, block.content);
  assert.equal(block.href, ' /offer ');

  const crop = Object.freeze({ left: 0, width: 1 });
  const image = Object.freeze({ ...imageValue, crop });
  const copiedImage = coerceFieldValue('image', image);
  assert.deepEqual(copiedImage, image);
  assert.notEqual(copiedImage['crop'], crop);
});

test('refuses non-data without invoking getters, inherited slots or coercion hooks', () => {
  let reads = 0;
  const getter = () => { reads++; throw new Error('unexpected getter'); };
  const hidden = Object.defineProperty({}, 'math', { value: 1 });
  const cyclic = { blocks: [] };
  cyclic.blocks.push(cyclic);
  const badBlocks = [
    Array(1), [{ n: Infinity }], [{ n: Symbol('value') }], [hidden], [Object.create({ href: '/offer' })],
    [Object.defineProperty({}, 'text', { get: getter, enumerable: true })],
  ];
  for (const blocks of badBlocks) refuses(() => coerceFieldValue('portableDoc', { blocks }), 'field-value');
  refuses(() => coerceFieldValue('portableDoc', cyclic), 'field-value');
  refuses(() => coerceFieldValue('image', Object.create(imageValue)), 'field-value');
  refuses(() => coerceFieldValue('image', { src: '/asset.png', alt: 5 }), 'field-value');
  refuses(() => coerceFieldValue('image', { get src() { return getter(); } }), 'field-value');
  refuses(() => coerceFieldValue('number', { valueOf: getter }), 'field-value');
  refuses(() => coerceFieldValue('text', { toString: getter }), 'field-value');
  assert.equal(reads, 0);
});

test('refuses prototype-polluting keys in structured values', () => {
  for (const key of ['__proto__', 'constructor', 'prototype', 'section.__proto__.entry']) {
    const data = JSON.parse(`{"${key}": {"fieldInferPolluted": true}}`);
    refuses(() => coerceFieldValue('image', { ...imageValue, data }), 'field-name');
    refuses(() => coerceFieldValue('portableDoc', { blocks: [data] }), 'field-name');
  }
  assert.equal(Object.hasOwn(Object.prototype, 'fieldInferPolluted'), false);
});

test('refuses unknown field types and surfaces', () => {
  refuses(() => Reflect.apply(coerceFieldValue, undefined, ['date', 'now']), 'field-type');
  refuses(() => Reflect.apply(coerceFieldValue, undefined, ['text', 'now', 'mail']), 'field-surface');
});
