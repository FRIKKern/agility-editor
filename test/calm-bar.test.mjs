// The editor's bar stays at the window's top while the page scrolls, also over a canvas wider than the editor, and
// scrolls away where it would take too much of a small window. What it says of its height is what it takes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { keepBarInView, rowHeight } from '../src/chrome/calm-bar.js';

/** An editor `top` px down the window with a bar `high` px tall. */
function mount({ high = 49, tall = 844, wide = false, line = 0 } = {}) {
  const { window } = new JSDOM('<main><div id=e><div id=b><p data-slot=agility-said></p></div></div></main>');
  /** @type {number[]} */ const scrolled = [];
  Object.assign(window, { innerHeight: tall,
    scrollBy: (/** @type {{ top: number }} */ { top }) => scrolled.push(top) });
  const editor = /** @type {HTMLElement} */ (window.document.getElementById('e'));
  const bar = /** @type {HTMLElement} */ (window.document.getElementById('b'));
  let top = 60;
  editor.style.overflowX = wide ? 'auto' : 'clip';
  Object.assign(editor, { getBoundingClientRect: () => ({ top, bottom: top + 1000, left: 0 }) });
  Object.defineProperty(editor, 'clientWidth', { value: 390 });
  Object.assign(bar, { getBoundingClientRect: () => ({ height: high, top: 0 }) });
  Object.assign(bar.children[0], { getBoundingClientRect: () => ({ top: line }) });
  const kept = keepBarInView(editor, bar), root = window.document.documentElement;
  const scroll = (/** @type {number} */ to) => { top = to; window.dispatchEvent(new window.Event('scroll')); };
  return { ...kept, window, scrolled, editor, bar, root, scroll, said: () => [root.style.scrollPaddingTop,
    editor.style.getPropertyValue('--agility-bar-height')] };
}

test('the bar sticks to the window, and says its height to what brings a block into view', () => {
  const { bar, said, scroll, destroy } = mount();
  assert.equal(bar.style.insetBlockStart, '0px');
  assert.deepEqual(said(), ['49px', '49px']);
  scroll(-400);
  assert.notEqual(bar.style.position, 'fixed', 'sticky holds it');
  destroy();
  assert.deepEqual(said(), ['', '']);
});

test('over a canvas that scrolls sideways it is fixed while the editor passes under it, and keeps its room', () => {
  const { bar, editor, scroll } = mount({ wide: true });
  assert.equal(bar.style.insetBlockStart, 'auto', 'the box that scrolls would push it down');
  scroll(-400);
  assert.deepEqual([bar.style.position, bar.style.insetBlockStart, bar.style.inlineSize], ['fixed', '0px', '390px']);
  assert.deepEqual([editor.style.paddingBlockStart, bar.style.margin], ['49px', '0px']);
  scroll(20);
  assert.deepEqual([bar.style.position, bar.style.inlineSize, editor.style.paddingBlockStart], ['sticky', '', '']);
  scroll(-980);
  assert.equal(bar.style.position, 'sticky', 'past the editor it goes with it');
});

test('a fixed bar that grows, as with a refused save, gives the page its new height at once', () => {
  const { bar, editor, scroll, fit } = mount({ wide: true });
  scroll(-400);
  assert.equal(editor.style.paddingBlockStart, '49px');
  Object.assign(bar, { getBoundingClientRect: () => ({ height: 90, top: 0 }) });
  fit();
  assert.equal(editor.style.paddingBlockStart, '90px');
});

test('where the bar would take over a fifth of the window, only its line of messages stays', () => {
  const { bar, said, window, scrolled } = mount({ high: 280, line: 220 });
  assert.equal(bar.style.insetBlockStart, '-220px');
  assert.deepEqual(said(), ['60px', '60px']);
  // Focus on a button above the line brings the whole bar back.
  bar.dispatchEvent(new window.Event('focusin'));
  assert.deepEqual(scrolled, []);
  Object.assign(bar, { getBoundingClientRect: () => ({ height: 280, top: -220 }) });
  bar.dispatchEvent(new window.Event('focusin'));
  assert.deepEqual(scrolled, [0]);
});

test('in a low, wide window the words stand beside the buttons, and the whole bar scrolls away, never a part', () => {
  const { bar, said, fit } = mount({ high: 97, tall: 450, line: 28 });
  const button = bar.insertBefore(bar.ownerDocument.createElement('button'), bar.children[0]);
  Object.assign(button, { getBoundingClientRect: () => ({ top: 12, bottom: 84 }) });
  fit();
  assert.equal(bar.style.insetBlockStart, 'auto', 'it isn’t held 28 px over the top');
  assert.deepEqual(said(), ['0px', '0px']);
  // Under the buttons, the line of messages stays as before, also while View's menu lies open further down.
  Object.assign(button, { getBoundingClientRect: () => ({ top: 6, bottom: 28 }) });
  const menu = bar.insertBefore(bar.ownerDocument.createElement('ui-popover-content'), button);
  const inside = menu.appendChild(bar.ownerDocument.createElement('button'));
  Object.assign(inside, { getBoundingClientRect: () => ({ top: 90, bottom: 160 }) });
  fit();
  assert.equal(bar.style.insetBlockStart, '-28px');
});

test('a switch is as high as a button, its frame included', () => {
  const node = new JSDOM('').window.document.createElement('div');
  rowHeight(node);
  assert.equal(node.style.boxSizing, 'border-box');
  rowHeight(null);
});
