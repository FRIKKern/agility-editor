// The editor's bar stays at the window's top while the page scrolls, also over a canvas wider than the editor, and
// scrolls away where it would take too much of a small window. What it says of its height is what it takes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { keepBarInView, rowHeight } from '../src/chrome/calm-bar.js';

/** An editor `top` px down the window with a bar `high` px tall. */
function mount({ high = 49, tall = 844, wide = false } = {}) {
  const { window } = new JSDOM('<main><div id=e><div id=b></div></div></main>');
  Object.assign(window, { innerHeight: tall });
  const editor = /** @type {HTMLElement} */ (window.document.getElementById('e'));
  const bar = /** @type {HTMLElement} */ (window.document.getElementById('b'));
  let top = 60;
  editor.style.overflowX = wide ? 'auto' : 'clip';
  Object.assign(editor, { getBoundingClientRect: () => ({ top, bottom: top + 1000, left: 0 }) });
  Object.defineProperty(editor, 'clientWidth', { value: 390 });
  Object.assign(bar, { getBoundingClientRect: () => ({ height: high }) });
  const kept = keepBarInView(editor, bar), root = window.document.documentElement;
  const scroll = (/** @type {number} */ to) => { top = to; window.dispatchEvent(new window.Event('scroll')); };
  return { ...kept, editor, bar, root, scroll, said: () => [root.style.scrollPaddingBlockStart,
    editor.style.getPropertyValue('--agility-bar-height')] };
}

test('the bar sticks to the window, and says its height to what brings a block into view', () => {
  const { bar, said, scroll, destroy } = mount();
  assert.equal(bar.style.insetBlockStart, '0');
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
  assert.deepEqual([bar.style.position, bar.style.insetBlockStart, bar.style.inlineSize], ['fixed', '0', '390px']);
  assert.deepEqual([editor.style.paddingBlockStart, bar.style.margin], ['49px', '0px']);
  scroll(20);
  assert.deepEqual([bar.style.position, bar.style.inlineSize, editor.style.paddingBlockStart], ['sticky', '', '']);
  scroll(-980);
  assert.equal(bar.style.position, 'sticky', 'past the editor it goes with it');
});

test('a bar over a fifth of the window, as at 200 % text on a phone, scrolls away', () => {
  const { bar, said } = mount({ high: 180 });
  assert.equal(bar.style.insetBlockStart, 'auto');
  assert.deepEqual(said(), ['', '0px']);
});

test('a switch is as high as a button, its frame included', () => {
  const node = new JSDOM('').window.document.createElement('div');
  rowHeight(node);
  assert.equal(node.style.boxSizing, 'border-box');
  rowHeight(null);
});
