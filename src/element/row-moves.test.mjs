// Alt+Up and Alt+Down on a page with columns, through the editor: the words, one Undo, and the page after it.
import { deepEqual, equal, match } from 'node:assert/strict';
import { test } from 'node:test';
import { columnsPage, overlaps } from '../../test-support/columns-page.mjs';
import { dispatchFrom, mount } from './embed-harness.mjs';

const open = (/** @type {number} */ n, frame = 'wide') => {
  const page = columnsPage(n), { el, doc } = mount({ frame }, page);
  const alt = (/** @type {string} */ id, /** @type {string} */ key, times = 1) => {
    el.focusBlock(id);
    for (let i = 0; i < times; i++) dispatchFrom(doc.activeElement, 'keydown', { key, altKey: true });
    dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
  };
  return { el, page, alt, note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '' };
};

test('every block, both ways, 1, 2 and 7 presses: nothing lies on anything, and one Undo brings the page back', () => {
  for (const n of [2, 3, 4]) for (const frame of ['wide', 'compact']) {
    const every = columnsPage(n).blocks.flatMap(({ id }) => ['ArrowUp', 'ArrowDown'].flatMap((key) =>
      [1, 2, 7].map((times) => /** @type {const} */ ([id, key, times]))));
    for (const [id, key, times] of every) {
      const { el, page, alt } = open(n, frame), at = `${n} ${frame} ${id} ${key} ${times}`;
      alt(id, key, times);
      for (const each of ['wide', 'compact']) deepEqual(overlaps(el.section, each), [], at);
      if (JSON.stringify(el.section) === JSON.stringify(page)) continue;
      el.undo();
      deepEqual(el.section, page, `${at}: one Undo`);
    }
  }
});

test('the note says where the block is, that it left a row, and when the phone page follows', () => {
  const past = open(3);
  past.alt('quote', 'ArrowUp');
  match(past.note(), /^Moved .+“quote”\. Block 2 of 12\. The phone page follows\.$/);
  const out = open(3);
  out.alt('c1p', 'ArrowUp');
  match(out.note(), /^Moved .+ out of the row, to a line of its own above it\. The phone page follows\.$/);
  const phone = open(3, 'compact');
  phone.alt('quote', 'ArrowUp');
  match(phone.note(), /^Moved .+“quote”\. Block 10 of 12\. The wide page stays as it was\.$/);
  equal(past.el.selected.join(), 'quote');
});

test('several chosen blocks go past the columns together', () => {
  const { el, note } = open(2);
  el.select(['quote', 'button']);
  const quote = /** @type {HTMLElement} */ (el.querySelector('[data-block-id="quote"]'));
  dispatchFrom(quote, 'keydown', { key: 'ArrowUp', altKey: true });
  dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
  equal(el.section.blocks.slice(0, 3).map(({ id }) => id).join(), 'title,quote,button');
  match(note(), /and 1 more block\. Blocks 2 and 3 of 9\. The phone page follows\.$/);
});
