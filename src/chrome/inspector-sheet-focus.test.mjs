// While the inspector is a sheet pinned to the bottom of the window, keyboard focus stays in view whole: a field in
// the sheet shows its hint above the pinned Apply row, and Tab out of the sheet brings the next control up from the
// bottom of the window instead of leaving it centred, higher than Delete block.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepSheetFocusInView } from './inspector-sheet-focus.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** @param {string} position */
function page(position) {
  const { window } = new JSDOM(`<main><aside class="inspector" style="position:${position};bottom:0">
    <section><ui-field data-slot="field"><ui-field-label data-slot="field-label">Link URL</ui-field-label>
      <ui-textarea><textarea data-slot="textarea" name="href" aria-label="Link URL"></textarea></ui-textarea>
      <p>Paste a web address…</p></ui-field>
    <div data-slot="agility-block-actions"><span tabindex="0">Delete block</span></div></section></aside>
    <div class="details"><ui-field data-slot="field"><ui-field-label data-slot="field-label">Field name</ui-field-label>
      <ui-input><input data-slot="input" aria-label="Field name"></ui-input></ui-field></div></main>`,
  { pretendToBeVisual: true });
  const { document } = window;
  /** @type {unknown[]} */ const scrolls = [];
  const aside = /** @type {HTMLElement} */ (document.querySelector('aside'));
  const rect = (/** @type {Element} */ el, /** @type {number} */ top, /** @type {number} */ bottom) => {
    el.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom, height: bottom - top });
  };
  aside.scrollBy = /** @type {any} */ ((/** @type {unknown} */ to) => scrolls.push(['sheet', to]));
  const style = window.getComputedStyle.bind(window);
  // jsdom reads no pseudo-element styles: the row's fade is 0 high here.
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ el, /** @type {string} */ pseudo) =>
    pseudo ? { height: '0px' } : style(el));
  window.scrollBy = /** @type {any} */ ((/** @type {unknown} */ to) => scrolls.push(['page', to]));
  rect(aside, 450, 768);
  rect(/** @type {Element} */ (document.querySelector('[data-slot=agility-block-actions]')), 692, 768);
  keepSheetFocusInView(/** @type {any} */ (window), aside);
  const frame = () => new Promise((done) => window.requestAnimationFrame(() => setTimeout(done)));
  return { window, document, aside, rect, scrolls, frame };
}

test('a field in the pinned sheet scrolls up whole, hint and all, above the Apply and Delete row', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  // The browser scrolled the textarea into view, but the hint's last line (to 709) is under the row (from 692).
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 709);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: 17, behavior: 'instant' }]]);
});

test('an error that shows as the author types is fitted above the row too', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 730);
  href.dispatchEvent(new window.Event('input', { bubbles: true }));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: 38, behavior: 'instant' }]]);
});

test('Tab from Delete block in the pinned sheet brings the next control up from the bottom, not centred', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const remove = /** @type {Element} */ (document.querySelector('[tabindex]'));
  const next = /** @type {Element} */ (document.querySelector('[aria-label="Field name"]'));
  rect(next, 1200, 1236);
  // Focus arrives below the sheet; the browser then centres it, higher on screen than Delete block was.
  next.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, relatedTarget: remove }));
  rect(/** @type {Element} */ (next.closest('ui-field')), 380, 440);
  await frame();
  assert.deepEqual(scrolls, [['page', { top: 440 - (768 - 16), behavior: 'instant' }]]);
});

test('a sheet that is not pinned, such as the wide column, is left to the browser', async (t) => {
  const { window, document, rect, scrolls, frame } = page('static');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 709);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  const next = /** @type {Element} */ (document.querySelector('[aria-label="Field name"]'));
  rect(next, 1200, 1236);
  next.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true, relatedTarget: href }));
  await frame();
  assert.deepEqual(scrolls, []);
});
