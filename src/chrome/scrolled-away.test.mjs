// Whether the author scrolled away from the chosen block. The panel is a sheet that grows at the page's end and gives
// the room back as the page scrolls up: it's asked of the sheet as the scroll leaves it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frame, mount } from '../../test-support/sheet-page.mjs';

for (const when of ['', ', also when an answer came before the page was told of the scroll']) {
  test(`a block clear of the sheet the scroll leaves wasn’t left: a push brings it back${when}`, async (t) => {
    const { window, doc, aside, at, editor, onSaved } = mount();
    t.after(() => window.close());
    const block = doc.createElement('div');
    Object.assign(block.dataset, { slot: 'agility-block', blockId: 'a1' });
    block.tabIndex = -1;
    let top = 100, lifts = 0;
    block.getBoundingClientRect = () => new window.DOMRect(0, top, 320, 50);
    block.scrollIntoView = () => { lifts++; };
    doc.querySelector('[data-slot=agility-canvas]').append(block);
    aside.getBoundingClientRect = () => {
      const height = parseFloat(aside.style.maxHeight) || 321;
      return new window.DOMRect(0, 844 - height, 390, height);
    };
    const stand = (/** @type {number} */ y) =>
      Object.defineProperty(window, 'scrollY', { configurable: true, value: y });
    stand(500);
    await frame();
    assert.equal(aside.style.maxHeight, '556px', 'at the end of the page the sheet grew to the room');
    block.focus();
    assert.equal(lifts, 0);
    // Up again: the block stands lower, under the tall sheet (288), and clear of the capped one (523).
    stand(200);
    at.canvasBottom = 1000;
    top = 400;
    if (when) onSaved();
    window.dispatchEvent(new window.Event('scroll'));
    await frame();
    assert.equal(aside.style.maxHeight, '', 'back at its cap');
    // A picture above it comes late.
    top = 600;
    onSaved();
    assert.equal(lifts, 1);
  });
}
