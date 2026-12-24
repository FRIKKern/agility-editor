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
    window.dispatchEvent(new window.Event('wheel'));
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

// The two rules meet: the form stands still under a press in it (inspector-sheet-press.js), also while a scroll is
// looked at, and a save that is answered during the press waits for the release.
for (const [what, stood, lifts] of /** @type {const} */ ([['out of its place: it stays there', -400, 0],
  ['and it is still whole: the save that pushes it out brings it back', 100, 1]])) {
  test(`the page glides under a press in the grown form, the block ${what}`, async (t) => {
    const { window, doc, aside, at, onSaved } = mount(), seen = { top: 100, lifts: 0 };
    t.after(() => window.close());
    const block = doc.createElement('div');
    Object.assign(block.dataset, { slot: 'agility-block', blockId: 'a1' });
    block.tabIndex = -1;
    block.getBoundingClientRect = () => new window.DOMRect(0, seen.top, 320, 50);
    block.scrollIntoView = () => { seen.lifts++; };
    doc.querySelector('[data-slot=agility-canvas]').append(block);
    aside.getBoundingClientRect = () => {
      const height = parseFloat(aside.style.maxHeight) || 321;
      return new window.DOMRect(0, 844 - height, 390, height);
    };
    const send = (/** @type {string} */ type) =>
      aside.querySelector('h2').dispatchEvent(new window.Event(type, { bubbles: true }));
    await frame();
    block.focus();
    assert.deepEqual([aside.style.maxHeight, seen.lifts], ['556px', 0], 'the form has grown');
    send('pointerdown');
    window.dispatchEvent(new window.Event('wheel')); // a trackpad's glide goes on under the press
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 200 });
    at.canvasBottom = 1000;
    seen.top = stood;
    window.dispatchEvent(new window.Event('scroll'));
    assert.equal(aside.style.maxHeight, '556px', 'the form stands still as the scroll is looked at');
    if (lifts) seen.top = 600;
    onSaved();
    await frame();
    assert.deepEqual([aside.style.maxHeight, seen.lifts], ['556px', 0], 'nothing moves before the release');
    send('pointerup');
    assert.deepEqual([aside.style.maxHeight, seen.lifts], ['556px', lifts], 'the block, at the release');
    send('click');
    assert.equal(aside.style.maxHeight, '', 'the form, once the click is through');
  });
}
