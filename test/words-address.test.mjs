import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasAddress } from '../src/chrome/words-address.js';

const HREF = 'https://example.org/';
const runs = [{ text: 'The ' }, { text: 'lamp', href: HREF }, { text: ' stands ' }, { text: 'here', href: 'https://a.example/' }];
/** @type {[string, number, number, string, boolean][]} */
const CASES = [
  ['nothing is written', 4, 8, '', true],
  ['only spaces are written', 4, 8, '  ', true],
  ['the words have it', 4, 8, HREF, true],
  ['the words have it, and it is written without its start', 4, 8, 'example.org/', true],
  ['the words have it, and it is written with capitals', 4, 8, 'HTTPS://Example.ORG/', true],
  ['the words have it, and it is written without the last slash', 4, 8, 'https://example.org', true],
  ['the words have it, but for the capitals after its name', 16, 20, 'https://a.example/Page', false],
  ['a part of the words has it', 5, 7, HREF, true],
  ['the caret stands after the words that have it', 8, 8, HREF, true],
  ['more words are chosen than have it', 2, 8, HREF, false],
  ['the words have another', 16, 20, HREF, false],
  ['the words have none', 9, 15, HREF, false],
  ['the caret stands in words without it', 2, 2, HREF, false],
  ['the caret stands before all words', 0, 0, HREF, false],
  ['half of it is written', 4, 8, 'https://ex', false],
  ['it is no address', 9, 15, 'not an address', false],
];
for (const [name, from, to, written, has] of CASES) {
  test(`${name}: ${has ? 'nothing is missing' : 'it isn’t finished'}`, () => {
    assert.equal(hasAddress(runs, from, to, written), has);
  });
}
