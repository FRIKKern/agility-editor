// The editor scrolls the page to the chosen block in more ways than one, and each is its own scroll, not the author's:
// a block that a save then pushes comes back (src/chrome/scrolled-away.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as own from '../src/chrome/scrolled-away.js';
import { revealBlock } from '../src/element/history-view.js';
import { mount } from '../test-support/sheet-page.mjs';

/** The page beside the panel's column, with `block` chosen, from `at.top` and 1,000 px tall: more than the window. */
function tall(/** @type {import('node:test').TestContext} */ t) {
  const { window, doc, at: page, editor, onSaved } = mount();
  t.after(() => window.close());
  page.pinned = false;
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
      // As Chrome does it, with the margins of index.html: by the top, 4 px down.
      go(how.block === 'start' ? 16 : 4);
    };
    block.append(handle);
    canvas.append(block);
    return { block, handle };
  };
  window.scrollBy = /** @type {any} */ ((/** @type {{ top: number }} */ { top }) => go(at.top - top));
  const told = () => { window.dispatchEvent(new window.Event('scroll')); };
  return { window, editor, canvas, at, go, draw, told, onSaved };
}

/** What else scrolls the page to the block. @type {Record<string, (me: any) => void>} */
const OWN = {
  'focus by key, Undo and + Block': ({ canvas }) => revealBlock(canvas),
  'Escape from the panel': ({ block }) => {
    block.scrollIntoView({ block: 'center' });
    own.brought(block);
  },
  'the form that opens': ({ editor }) => own.scrollToClear(editor, 8),
};
for (const [what, scroll] of Object.entries(OWN)) {
  test(`a block taller than the window that a save pushes comes back after the editor’s own scroll: ${what}`, (t) => {
    const me = tall(t), { at, told, onSaved } = me, { block } = me.draw();
    block.focus();
    assert.deepEqual([at.top, at.lifts], [16, 1], 'by its top');
    scroll({ ...me, block });
    assert.notEqual(at.top, 16, 'and a little further');
    told();
    at.top = 500;
    onSaved();
    assert.deepEqual([at.top, at.lifts], [16, 2]);
    // The author's own scroll still counts.
    me.go(-400);
    told();
    onSaved();
    assert.deepEqual([at.top, at.lifts], [-400, 2]);
  });
}

test('a canvas drawn anew gives the focus back to the width handle: the page stays where the author scrolled', (t) => {
  const { at, go, draw, told } = tall(t), { block, handle } = draw();
  handle.focus();
  assert.equal(at.lifts, 1);
  go(-400);
  told();
  handle.blur();
  block.remove();
  draw().handle.focus();
  assert.deepEqual([at.top, at.lifts], [-400, 1]);
});
