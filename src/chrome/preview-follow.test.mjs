// The Terminal box's follow (scout 22, window B): while Previous or Next block has focus, their row sticks to the
// box's top and the block comes in under it; focus coming into the frame brings the block it names into the box.
import { equal, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fitPreviews } from './preview-dock.js';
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

test('Next block shows a five-line picture under the buttons at 200 %, even after a late redraw', async t => {
  const { window } = new JSDOM(`<main><div id="dock"><section id="tui-preview">
    <div data-slot="agility-tui-focus-actions"><span tabindex="0">Next block</span></div>
    <pre data-focus-block="intro"></pre></section></div><article></article></main>`, { pretendToBeVisual: true });
  t.after(() => window.close());
  const doc = window.document, region = doc.querySelector('section'), pre = doc.querySelector('pre');
  const next = doc.querySelector('span'), editor = doc.querySelector('article');
  window.innerHeight = 720;
  doc.documentElement.style.fontSize = '32px';
  editor.getBoundingClientRect = () => ({ top: 110 });
  next.parentElement.getBoundingClientRect = () => ({ height: 72 });
  Object.defineProperty(region, 'clientHeight', { get: () => parseFloat(region.style.maxHeight) - 2 });
  Object.defineProperties(pre, { clientHeight: { value: 400 }, scrollHeight: { value: 1100 } });
  pre.getBoundingClientRect = () => ({ top: 250 - region.scrollTop });
  // At 48 columns the image description wraps onto two lines. With its caption and both
  // borders the range occupies five lines at 1.15 × 32 px, rounded out to the ink.
  let offset = 150;
  const ink = () => {
    const top = pre.getBoundingClientRect().top + offset - pre.scrollTop;
    return { top, bottom: top + 185 };
  };
  window.Range.prototype.getBoundingClientRect = ink;
  const visible = () => {
    equal(doc.activeElement, next);
    ok(ink().top >= 72 + 8 && ink().bottom <= region.clientHeight - 8, 'both edges clear of the buttons and box');
    ok(offset >= pre.scrollTop && offset + 185 <= pre.scrollTop + pre.clientHeight, 'inside the frame too');
  };
  fitPreviews(doc.querySelector('#dock'), editor);
  const paint = () => new Promise(done => window.requestAnimationFrame(done));
  next.focus();
  pre.textContent = ['┏━━━━━━━━━━━━┓', '┃ [image: A  ┃', '┃ triangle]  ┃',
    '┃ A study    ┃', '┗━━━━━━━━━━━━┛'].join('\n');
  pre.dataset.focusBlock = 'img';
  await paint();
  visible();
  offset += 150;
  pre.prepend('earlier picture\n');
  await paint();
  visible();
  pre.dispatchEvent(new window.Event('wheel', { bubbles: true }));
  pre.scrollTop = 0;
  region.scrollTop = 10;
  offset += 37;
  pre.prepend('saved line\n');
  pre.dataset.focusBlock = 'img';
  await paint();
  equal(region.scrollTop, 10);
  equal(pre.scrollTop, 0, 'a save after scrolling leaves both boxes alone');
});
