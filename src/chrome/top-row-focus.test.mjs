// Show result gives way to Publish request when the result comes into sight, and the focus goes with it. The page stays
// where the author has scrolled to by then, also when the browser hasn't told of that scroll yet.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate as soon } from 'node:timers/promises';
import { keepRowInView, showNextStep } from './top-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the page doesn’t go back when the next step takes the focus from the one before', async () => {
  const { window: win } = new JSDOM('<header><b><button data-slot=button>Show result</button></b>'
    + '<u><span data-slot=button tabindex=0>Publish request</span></u></header>');
  const doc = win.document, went = /** @type {number[]} */ ([]);
  let scrollY = 0;
  Object.defineProperty(win, 'scrollY', { get: () => scrollY });
  Object.assign(win, { scrollTo: (/** @type {{ top: number }} */ { top }) => went.push(top) });
  const header = /** @type {HTMLElement} */ (doc.querySelector('header'));
  const [check, group] = /** @type {HTMLElement[]} */ ([...header.children]);
  const button = /** @type {HTMLElement} */ (check.firstElementChild);
  const publish = /** @type {HTMLElement} */ (group.firstElementChild);
  keepRowInView({ doc, header, bar: null, steps: null, said: null, small: () => true });
  showNextStep({ doc, header, check, group, alone: () => true });
  button.focus();
  scrollY = 2000; // at the result
  win.dispatchEvent(new win.Event('scroll'));
  scrollY = 500; // and on to a block, before the next scroll event
  button.textContent = 'Check page'; // the result was seen
  await soon();
  assert.ok(doc.activeElement === publish);
  assert.deepEqual(went, []);
  // What the browser moves for the focus still goes back.
  publish.blur();
  publish.focus();
  assert.deepEqual(went, [2000]);
});
