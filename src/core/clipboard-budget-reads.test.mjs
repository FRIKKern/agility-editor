// One clipboard call reads at most a fixed budget of the caller's values: every own key and every visit to a
// shared value count, so neither an options bag full of unused keys nor a chain of shared lists is read whole, and
// past the budget the call is refused, never cut short as fine. Text the clipboard parses itself is not charged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizePaste, serializeClipboard } from './clipboard.js';

const note = { id: 'note', type: 'paragraph', content: 'Body' };
const TOO_LARGE = /Invalid Agility clipboard: the input is too large to read$/;

test('a chain of shared lists is refused past the read budget, never copied as fine', () => {
  /** @param {number} depth */
  const chain = (depth) => {
    /** @type {unknown} */ let value = 0;
    for (let i = 0; i < depth; i++) value = [value, value];
    return value;
  };
  const small = JSON.parse(serializeClipboard([{ ...note, content: chain(8) }])).blocks[0].content;
  assert.deepEqual(small, chain(8));
  assert.throws(() => serializeClipboard([{ ...note, content: chain(20) }]), (error) =>
    error instanceof TypeError && TOO_LARGE.test(error.message));
  assert.throws(() => normalizePaste({ kind: 'agility-clipboard', version: 1,
    blocks: [{ ...note, content: chain(20) }] }), TOO_LARGE);
  // Text the clipboard parses itself is not charged: a million values in one list are read as they are.
  const text = `{"kind":"agility-clipboard","version":1,"blocks":[{"id":"n","type":"paragraph","content":[${
    '0,'.repeat(0x100000)}0]}]}`;
  const content = /** @type {unknown[]} */ (normalizePaste(text).blocks[0].content);
  assert.equal(content.length, 0x100001);
});
