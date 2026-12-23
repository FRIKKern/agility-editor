// In a low window the panel's line stays at the foot of its open form, where Details was pressed, and a field higher
// than the room scrolls above it (inspector-pinned-row.js). Beside the page the foot may have more lines of buttons.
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

test('the room a focused field is scrolled clear of is as high as the foot, however many lines it has', async (t) => {
  const { window } = new JSDOM(`<aside><section class="panel"><div data-slot="agility-block-actions">
    <span tabindex="0">Apply</span></div></section></aside>`, { pretendToBeVisual: true });
  t.after(() => window.close());
  const doc = window.document, aside = /** @type {HTMLElement} */ (doc.querySelector('aside'));
  const row = /** @type {Element} */ (doc.querySelector('[data-slot=agility-block-actions]'));
  const style = window.getComputedStyle, seen = /** @type {unknown[]} */ ([]);
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ el, /** @type {string} */ pseudo) =>
    pseudo ? { height: '32px' } : style.call(window, el));
  let resized = () => {}, high = 54;
  Object.assign(window, { ResizeObserver: class {
    constructor(/** @type {() => void} */ run) { resized = run; }
    observe(/** @type {unknown} */ node) { seen.push(node); }
  } });
  row.getBoundingClientRect = () => /** @type {DOMRect} */ ({ height: high });
  // The column beside the page, which lies over nothing.
  const pin = keepRowPinned(/** @type {any} */ (window), aside, () => false);
  pin();
  pin();
  deepEqual([aside.style.scrollPaddingBlockEnd, seen], ['94px', [aside, row]], 'one line, its fade and a ring');
  // Move up and Move down come, and the buttons take two lines. Also while Apply has the focus.
  /** @type {HTMLElement} */ (doc.querySelector('[tabindex]')).focus();
  high = 98;
  resized();
  await new Promise((done) => { window.requestAnimationFrame(() => setTimeout(done)); });
  equal(aside.style.scrollPaddingBlockEnd, '138px');
});
