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
  const { window } = new JSDOM(`<main><div data-slot="agility-bar"><div aria-label="Width">Width</div></div>
    <div data-slot="agility-canvas"><div data-slot="agility-block">Welcome</div></div>
    <aside class="inspector" style="position:${position};bottom:0">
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
  const rect = (/** @type {Element} */ el, /** @type {number} */ top, /** @type {number} */ bottom, left = 0,
    right = 390) => {
    el.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top, bottom, height: bottom - top, left, right });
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
  const href = /** @type {HTMLElement} */ (document.querySelector('[name=href]'));
  const field = /** @type {Element} */ (href.closest('ui-field'));
  rect(field, 450, 560);
  href.focus();
  await frame();
  rect(field, 600, 730);
  href.dispatchEvent(new window.Event('input', { bubbles: true }));
  await frame();
  // While typing it only goes down: a label above the top stays where it is.
  rect(field, 400, 560);
  href.dispatchEvent(new window.Event('input', { bubbles: true }));
  await frame();
  // An input the editor sends while focus is elsewhere, as a failed save does with focus on Apply, moves nothing.
  href.blur();
  rect(field, 600, 730);
  href.dispatchEvent(new window.Event('input', { bubbles: true }));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: 38, behavior: 'instant' }]]);
});

test('a field taller than the whole sheet shows from its label, but never cuts the focused control', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  const field = /** @type {Element} */ (href.closest('ui-field'));
  // The sheet is 450–768 and the field 360 high, with its label above the top: it comes down to its label.
  rect(field, 250, 610);
  rect(href, 280, 320);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  await frame();
  // A control at the field's end, such as Choose image… below an error, brings that end up to the sheet's instead.
  rect(field, 420, 780);
  rect(href, 740, 780);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: -200, behavior: 'instant' }],
    ['sheet', { top: 20, behavior: 'instant' }]], 'it ends 8 px above the sheet\'s edge, for its ring');
});

test('a row taller than the room above it, as at 200 % text on a phone, goes with the fields', async (t) => {
  const { window, document, aside, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  const row = /** @type {HTMLElement} */ (document.querySelector('[data-slot=agility-block-actions]'));
  // Apply and Delete block wrap to 248 of the sheet's 318: the 100 high field under the row has 70 above it.
  rect(row, 520, 768);
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 700);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  await frame();
  assert.equal(row.style.bottom, 'auto', 'the row is no longer pinned over the field');
  assert.deepEqual(scrolls, [], 'the field is whole in the sheet, so nothing scrolls');
  // Normal text gives the room back, and the row is pinned again.
  rect(row, 692, 768);
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(row.style.bottom, '');
  // A note beside Apply grows the row again while focus is in it: the row stays with the author.
  /** @type {HTMLElement} */ (row.querySelector('[tabindex]')).focus();
  rect(row, 520, 768);
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(row.style.bottom, '', 'Apply and its note stay in view');
  // Focus after the row, as on Apply layout, leaves its ring room at the sheet's end: 0 px cut it at the window's edge.
  Object.assign(aside.appendChild(document.createElement('span')), { tabIndex: 0 }).focus();
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(aside.style.scrollPaddingBlockEnd, '8px');
});

test('Shift+Tab to a field under the top fade brings it down whole', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {Element} */ (document.querySelector('[name=href]'));
  rect(/** @type {Element} */ (href.closest('ui-field')), 420, 520);
  rect(href, 445, 485);
  href.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: -30, behavior: 'instant' }]]);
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

test('Tab onto a control above the sheet that the sheet covers lifts the page just clear of it', async (t) => {
  const { window, document, aside, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const width = /** @type {Element} */ (document.querySelector('[aria-label=Width]'));
  const block = /** @type {Element} */ (document.querySelector('[data-slot=agility-block]'));
  const focus = async (/** @type {Element} */ el) => {
    el.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
    await frame();
  };
  // Width, in the editor's bar under a docked preview, is drawn under the sheet's top (450).
  rect(width, 470, 506);
  rect(block, 600, 700);
  // Pressed, it is where the author sees it: nothing moves.
  document.dispatchEvent(new window.Event('pointerdown'));
  await focus(width);
  document.dispatchEvent(new window.Event('pointerup'));
  await frame();
  // By keyboard it rises to 16 px above the sheet.
  await focus(width);
  // The canvas lifts its own blocks; a control already above the sheet stays.
  await focus(block);
  rect(width, 380, 416);
  await focus(width);
  // One taller than the room above the sheet keeps its top 16 px into the window.
  rect(width, 100, 600);
  await focus(width);
  // From 1660 px the pinned inspector is a column on the right: Width, left of it, is not under it.
  rect(aside, 79, 304, 1236, 1680);
  rect(width, 150, 186, 160, 220);
  await focus(width);
  assert.deepEqual(scrolls, [['page', { top: 506 + 16 - 450, behavior: 'instant' }],
    ['page', { top: 100 - 16, behavior: 'instant' }]]);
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

test('a pointer press never moves the sheet before its release, so the release lands where it pressed', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {HTMLElement} */ (document.querySelector('[name=href]'));
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 709);
  window.dispatchEvent(new window.Event('pointerdown'));
  // The field under the press blurs first; only the window's own blur ends a press.
  href.dispatchEvent(new window.FocusEvent('blur'));
  href.focus();
  await frame();
  assert.deepEqual(scrolls, [], 'nothing moves while the pointer is down');
  window.dispatchEvent(new window.Event('pointerup'));
  await frame();
  assert.deepEqual(scrolls, [['sheet', { top: 17, behavior: 'instant' }]], 'the field is fitted after the release');
});

test('a press whose click moves focus on fits only where focus went', async (t) => {
  const { window, document, rect, scrolls, frame } = page('sticky');
  t.after(() => window.close());
  const href = /** @type {HTMLElement} */ (document.querySelector('[name=href]'));
  rect(/** @type {Element} */ (href.closest('ui-field')), 600, 709);
  window.dispatchEvent(new window.Event('pointerdown'));
  href.focus();
  href.blur();
  window.dispatchEvent(new window.Event('pointerup'));
  await frame();
  assert.deepEqual(scrolls, []);
});
