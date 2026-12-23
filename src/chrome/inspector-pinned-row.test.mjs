// In a low window the panel's line stays at the foot of its open form, where Details was pressed, and a field higher
// than the room scrolls above it (inspector-pinned-row.js).
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepRowPinned } from './inspector-pinned-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the line stays at normal text size, and goes with the fields where the room is too little', (t) => {
  const { window } = new JSDOM(`<aside data-line data-open><section class="panel"><div data-slot="field"></div>
    <div data-slot="agility-line-actions"></div></section></aside>`);
  t.after(() => window.close());
  const doc = window.document, find = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (
    doc.querySelector(selector));
  const aside = find('aside'), row = find('[data-slot=agility-line-actions]'), style = window.getComputedStyle;
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ el, /** @type {string} */ pseudo) =>
    pseudo ? { height: '32px' } : style.call(window, el));
  const pin = keepRowPinned(/** @type {any} */ (window), aside, () => true);
  const drawn = (/** @type {number} */ form, /** @type {number} */ field, size = '16px') => {
    doc.documentElement.style.fontSize = size;
    for (const [node, height] of /** @type {[Element, number][]} */ ([[aside, form], [row, 52],
      [find('[data-slot=field]'), field]])) {
      node.getBoundingClientRect = () => /** @type {DOMRect} */ ({ height });
    }
    pin();
    return row.style.bottom;
  };
  // 600 px high, the form is 228 px. A heading's link target and an image's address are higher than its room.
  deepEqual([drawn(228, 128), drawn(228, 145)], ['', '']);
  equal(drawn(170, 128), 'auto', 'no room for a name and its box');
  equal(drawn(228, 145, '32px'), 'auto', '200 % text');
  equal(drawn(420, 145, '32px'), '', 'with room for all of the field it stays there too');
});
