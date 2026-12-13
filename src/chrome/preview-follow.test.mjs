// The Terminal box's follow (scout 22, window B): while Previous or Next block has focus, their row sticks to the
// box's top and the block comes in under it; focus coming into the frame brings the block it names into the box.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { followBlock } from './preview-follow.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

// jsdom has no layout: the box is 200 px tall at the window's top, the buttons' row 36 px tall, and the heavy pane
// where `pane` says, 400 px down the box's content, so it moves up as the box scrolls.
function terminalBox() {
  const frame = '┌──┐\n│a │\n└──┘\n┏━━┓\n┃b ┃\n┗━━┛';
  const { window } = new JSDOM(`<!doctype html><section><div data-slot="agility-tui-focus-actions">
    <span tabindex="0">Next block</span></div><pre tabindex="0">${frame}</pre></section><i tabindex="0">outside</i>`,
  { pretendToBeVisual: true });
  const doc = window.document;
  const region = /** @type {HTMLElement} */ (doc.querySelector('section'));
  const [next, outside] = /** @type {HTMLElement[]} */ ([...doc.querySelectorAll('span, i')]);
  const pre = /** @type {HTMLElement} */ (doc.querySelector('pre'));
  pre.dataset.focusBlock = 'a';
  let top = 0;
  Object.defineProperties(region, { clientHeight: { get: () => 200 },
    scrollTop: { get: () => top, set: (/** @type {number} */ to) => { top = to; } } });
  region.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 0 });
  const row = /** @type {HTMLElement} */ (next.parentElement);
  row.getBoundingClientRect = () => /** @type {DOMRect} */ ({ height: 36 });
  const pane = { height: 80 };
  window.Range.prototype.getBoundingClientRect = () => /** @type {DOMRect} */ (
    { top: 400 - top, bottom: 400 + pane.height - top });
  followBlock(region, /** @type {any} */ (window), 8);
  const later = () => new Promise((done) => window.requestAnimationFrame(() => done(undefined)));
  const at = (/** @type {number} */ to) => { top = to; };
  return { region, row, next, outside, pre, pane, frame: later, scrolled: () => top, at };
}

test('while Next block has focus its row sticks to the box\'s top, and a step shows the block under it', async () => {
  const box = terminalBox();
  box.next.focus();
  equal(box.row.style.position, 'sticky', 'the row sticks while a button in it has focus');
  box.pre.dataset.focusBlock = 'b';
  await box.frame();
  equal(box.scrolled(), 288, 'a pane that fits: the least scroll, ending 8 px above the box\'s bottom');
  box.at(0);
  box.pane.height = 160;
  box.pre.dataset.focusBlock = 'a';
  await box.frame();
  equal(box.scrolled(), 356, 'a pane taller than what the row leaves starts 8 px under the row');
  box.outside.focus();
  equal(box.row.style.position, '', 'focus out of the row: it scrolls with the frame again');
  box.at(0);
  box.pre.dataset.focusBlock = 'b';
  await box.frame();
  equal(box.scrolled(), 368, 'no row held: the same pane fits whole, 8 px above the box\'s bottom, as before');
});

test('focus coming into the frame brings the block it names into the box, a frame later', async () => {
  const box = terminalBox();
  box.next.focus();
  await box.frame();
  equal(box.scrolled(), 0, 'focus on Next block moves nothing');
  box.pre.focus();
  equal(box.scrolled(), 0, 'not before the browser has scrolled for the focus');
  await box.frame();
  equal(box.scrolled(), 288, 'the pane whole, 8 px above the box\'s bottom');
  delete box.pre.dataset.focusBlock;
  await box.frame();
  box.at(0);
  box.outside.focus();
  box.pre.focus();
  await box.frame();
  equal(box.scrolled(), 0, 'a frame with no block named moves nothing');
});
