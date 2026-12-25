// The editor scrolls the page to the chosen block in more ways than one, and each is its own scroll, not the author's:
// a block that a save then pushes comes back (src/chrome/scrolled-away.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountPanelLine, openForm } from '../src/chrome/panel-line.js';
import { revealBlock } from '../src/element/history-view.js';
import { frame, mount } from '../test-support/sheet-page.mjs';

/** The page with the panel over its foot, from 523 px, and with `block` chosen, from `at.top` and 1,000 px tall: more
 * than the window. */
function tall(/** @type {import('node:test').TestContext} */ t) {
  const { window, doc, aside, at: page, editor, onSaved } = mount();
  t.after(async () => {
    await frame(); // what still waits for one
    window.close();
  });
  // The page goes on under the panel, which then has no room to grow.
  page.canvasBottom = 2000;
  aside.getBoundingClientRect = () => new window.DOMRect(0, 523, 390, 321);
  aside.scrollBy = () => {};
  const canvas = doc.querySelector('[data-slot=agility-canvas]'), at = { top: 900, lifts: 0 };
  const stand = (/** @type {number} */ y) =>
    Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
  /** The page goes so that the block stands at `top`. */
  const go = (/** @type {number} */ top) => {
    stand(window.scrollY + at.top - top);
    at.top = top;
  };
  const draw = () => {
    const block = doc.createElement('div'), handle = doc.createElement('span');
    Object.assign(block.dataset, { slot: 'agility-block', blockId: 'a1' });
    handle.dataset.resize = 'e';
    block.tabIndex = handle.tabIndex = -1;
    block.getBoundingClientRect = () => new window.DOMRect(0, at.top, 320, 1000);
    block.scrollIntoView = (/** @type {any} */ how) => {
      if (how.block === 'start') at.lifts++;
      // As Chrome does it, with the margins of index.html: by the top, 4 px down, or its middle in the window's.
      go(how.block === 'start' ? 16 : how.block === 'center' ? (844 - 1000) / 2 : 4);
    };
    block.append(handle);
    canvas.append(block);
    return { block, handle };
  };
  window.scrollBy = /** @type {any} */ ((/** @type {{ top: number }} */ { top }) => go(at.top - top));
  const told = () => { window.dispatchEvent(new window.Event('scroll')); };
  /** The author does, by wheel. */
  const wheel = (/** @type {number} */ top) => {
    window.dispatchEvent(new window.Event('wheel'));
    go(top);
  };
  return { window, doc, aside, page, editor, canvas, at, go, wheel, draw, told, onSaved };
}

/** What else scrolls the page to the block, each by the code that does it.
 * @type {Record<string, (me: any) => void | Promise<void>>} */
const OWN = {
  'focus by key, Undo and + Block': ({ canvas }) => revealBlock(canvas),
  // A block that was double-clicked: the focus is in its field, and the author has read on in the page.
  async 'Escape from the panel'({ window, aside, editor, block, wheel, told }) {
    editor.focusBlock = () => {
      block.focus();
      return true;
    };
    for (const type of ['pointerdown', 'pointerup']) {
      block.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), { pointerType: 'mouse' }));
    }
    const field = aside.querySelector('[data-block-type]:not([hidden]) [name=label]');
    field.focus();
    await frame();
    wheel(-300);
    told();
    field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(window.document.activeElement, block, 'back at the block');
  },
  'the form that opens'({ window, doc, aside, editor }) {
    window.matchMedia = () => ({ matches: false, addEventListener() {} });
    const panel = aside.querySelector('[data-slot=agility-block-inspector]'), name = doc.createElement('div');
    name.dataset.slot = 'agility-panel-add';
    name.append(panel.querySelector('h2'));
    panel.prepend(name);
    editor.frame = 'wide';
    mountPanelLine({ doc, editor, inspector: aside });
    openForm(aside);
    assert.ok(aside.hasAttribute('data-open'));
  },
  // It says why the page's only block can't be deleted.
  async 'the panel’s room for the last block'({ window, page, editor, block }) {
    editor.section.blocks = editor.section.blocks.filter((/** @type {{ id: string }} */ { id }) => id === 'a1');
    block.setAttribute('aria-selected', 'true');
    page.canvasBottom = 844 + 8;
    editor.dispatchEvent(new window.CustomEvent('bp-agility:select', { bubbles: true }));
    await frame();
  },
};
for (const [what, scroll] of Object.entries(OWN)) {
  test(`a tall block that a save pushes comes back after the editor’s own scroll: ${what}`, async (t) => {
    const me = tall(t), { at, told, onSaved } = me, { block } = me.draw();
    block.focus();
    assert.equal(at.top, 16, 'by its top');
    await scroll({ ...me, block });
    assert.notEqual(at.top, 16, 'and a little further');
    told();
    at.top = 500;
    onSaved();
    assert.equal(at.top, 16);
    // The author's own scroll still counts.
    me.wheel(-400);
    told();
    onSaved();
    assert.equal(at.top, -400);
  });
}

for (const tell of [true, false]) {
  test(`a turned phone draws the canvas in another layout: the block comes back, also when it was scrolled away${
    tell ? '' : ', also before the page is told'}`, (t) => {
    const { canvas, at, wheel, draw, told, onSaved } = tall(t), { block } = draw();
    canvas.dataset.frame = 'compact';
    block.focus();
    wheel(-1400);
    if (tell) told();
    block.blur();
    block.remove();
    canvas.dataset.frame = 'wide';
    draw().block.focus();
    assert.deepEqual([at.top, at.lifts], [16, 2]);
    told();
    at.top = 500;
    onSaved();
    assert.deepEqual([at.top, at.lifts], [16, 3], 'and after a save that pushes it');
  });
}

test('a canvas drawn anew gives the focus back to the width handle: the page stays where the author scrolled', (t) => {
  const { at, wheel, draw, told } = tall(t), { block, handle } = draw();
  handle.focus();
  assert.equal(at.lifts, 1);
  wheel(-400);
  told();
  handle.blur();
  block.remove();
  draw().handle.focus();
  assert.deepEqual([at.top, at.lifts], [-400, 1]);
});
