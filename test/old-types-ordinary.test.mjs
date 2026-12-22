// Ordinary pages of this editor read as they did before old types got their words. The words before are kept in
// test-support/ordinary-words.json, made on the code from before (ordinary-blocks.mjs says how). Pure Node and jsdom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSurfaceParity } from '../src/chrome/surface-parity-checks.js';
import { NESTED, ORDINARY, wordsBefore, wordsNow } from '../test-support/ordinary-blocks.mjs';
import { pageOf } from '../test-support/old-types.mjs';

const before = wordsBefore(), now = wordsNow();
const hidden = (/** @type {any} */ block) => createSurfaceParity(pageOf(block).sections[0])().hidden;

test('the words from before are here for each block', () => {
  assert.deepEqual(Object.keys(before), [...Object.keys(ORDINARY), ...Object.keys(NESTED)]);
  assert.ok(Object.keys(ORDINARY).length > 15);
});

for (const [name, block] of Object.entries(ORDINARY)) {
  test(`${name}: the same words as before on every surface, and nothing new on Check page`, () => {
    assert.deepEqual(now[name], before[name]);
    assert.deepEqual(hidden(block), []);
  });
}

for (const [name, block] of Object.entries(NESTED)) {
  test(`a link and a text ${name}: as before on Web, and in Email and Terminal too`, () => {
    const { email, 'email, text part': text, terminal, ...web } = now[name];
    for (const [surface, words] of Object.entries(web)) assert.equal(words, before[name][surface], surface);
    for (const words of [email, text, terminal]) assert.match(words, /One[^]*Read more[^]*Open|Read more[^]*Open/);
    assert.deepEqual(hidden(block), []);
  });
}
