// Show result gives way to Publish request when the result comes into sight, and the focus goes with it. The page stays
// where the author has scrolled to by then, also when the browser hasn't told of that scroll yet.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { keepRowInView, showNextStep } from './top-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A phone that shows Show result, with the focus on it. The row is `high` px tall in a window of 640. */
function phone(high = 0) {
  const { window: win } = new JSDOM('<header><ui-button><button data-slot=button>Show result</button></ui-button>'
    + '<u><span data-slot=button tabindex=0>Publish request</span></u></header>');
  const doc = win.document, went = /** @type {number[]} */ ([]);
  let scrollY = 0;
  Object.defineProperty(win, 'scrollY', { get: () => scrollY });
  Object.assign(win, { innerHeight: 640, scrollTo: (/** @type {{ top: number }} */ { top }) => went.push(top) });
  const header = /** @type {HTMLElement} */ (doc.querySelector('header'));
  Object.defineProperty(header, 'offsetHeight', { value: high });
  header.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 0, height: high, bottom: high, left: 0 });
  const [check, group] = /** @type {HTMLElement[]} */ ([...header.children]);
  const button = /** @type {HTMLElement} */ (check.firstElementChild);
  const publish = /** @type {HTMLElement} */ (group.firstElementChild);
  keepRowInView({ doc, header, bar: null, steps: null, said: null, small: () => true });
  showNextStep({ doc, header, check, group, alone: () => true });
  button.focus();
  return { doc, publish, went, jump: (/** @type {number} */ to) => { scrollY = to; },
    scroll: (/** @type {number} */ to) => {
      scrollY = to;
      win.dispatchEvent(new win.Event('scroll'));
    },
    seen: async () => { button.textContent = 'Check page'; await soon(); } };
}

test('the page doesn’t go back when the next step takes the focus from the one before', async () => {
  const { doc, publish, went, scroll, jump, seen } = phone();
  scroll(2000); // at the result
  jump(500); // and on to a block, before the next scroll event
  await seen();
  assert.ok(doc.activeElement === publish);
  assert.deepEqual(went, []);
  // What the browser moves for the focus still goes back.
  publish.blur();
  publish.focus();
  assert.deepEqual(went, [2000]);
});

test('nor does it go to its top where the row is too high to stay, unless the author goes to the button', async () => {
  const { doc, publish, went, scroll, seen } = phone(315); // 320 px wide at 200 % text
  publish.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: -30 });
  scroll(2000);
  await seen();
  assert.ok(doc.activeElement === publish);
  assert.deepEqual(went, []);
  publish.blur();
  publish.focus(); // as Tab does
  assert.deepEqual(went, [0]);
});

test('the filter in + Block can take focus before the popover fits without bringing the header back', () => {
  const { doc, went, scroll } = phone(315);
  const content = doc.createElement('ui-popover-content'), filter = doc.createElement('ui-input');
  filter.tabIndex = 0;
  content.append(filter);
  doc.querySelector('header').append(content);
  scroll(11052);
  filter.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: -30 });
  filter.focus();
  assert.equal(doc.activeElement, filter);
  assert.deepEqual(went, []);
});
