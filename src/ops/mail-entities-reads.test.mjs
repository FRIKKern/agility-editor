import { equal } from 'node:assert/strict';
import { test } from 'node:test';
import { ATTRIBUTE_REFERENCE, decode } from './mail-entities.js';

// Taken before any test plants anything, so every planted member is put back with what was there.
const ownKeys = Reflect.ownKeys;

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
