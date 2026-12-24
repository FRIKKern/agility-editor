// Which scrolls of the page are the author's (src/chrome/scrolled-away.js): only those take the chosen block out of
// what a save brings back. Any other is the editor's own, the browser's, or one that isn't known, and then the block
// comes back. How a real browser tells of a finger and of its scroll bar can't be seen here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frame, mount } from '../test-support/sheet-page.mjs';

/** Longer than a scroll of the author's can stand still, and then a frame. */
const rest = async () => {
  await new Promise((done) => setTimeout(done, 300));
  await frame();
};

/** The page with the panel over its foot, from 523 px, and the block chosen, whole and with the focus. */
function chosen(/** @type {import('node:test').TestContext} */ t) {
  const { window, doc, aside, at, onSaved } = mount();
  t.after(() => window.close());
  at.canvasBottom = 2000;
  aside.getBoundingClientRect = () => new window.DOMRect(0, 523, 390, 321);
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-canvas]'));
  const seen = { top: 100, lifts: 0 };
  const send = (/** @type {EventTarget} */ on, /** @type {string} */ type, more = {}) => on.dispatchEvent(
    Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { pointerType: 'touch', ...more }));
  /** Draws the canvas anew. The focus goes to the block. */
  const draw = () => {
    /** @type {any} */ (doc.activeElement).blur();
    const block = doc.createElement('div');
    Object.assign(block.dataset, { slot: 'agility-block', blockId: 'a1' });
    block.tabIndex = -1;
    block.getBoundingClientRect = () => new window.DOMRect(0, seen.top, 320, 50);
    block.scrollIntoView = () => {
      seen.lifts++;
      seen.top = 100;
    };
    canvas.replaceChildren(block);
    block.focus();
    return block;
  };
  const block = draw();
  assert.equal(seen.lifts, 0, 'it is in its place');
  /** The page scrolls until the block stands at `top`. */
  const go = (top = -400) => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: window.scrollY + seen.top - top });
    seen.top = top;
    send(window, 'scroll');
  };
  const key = (/** @type {string} */ name) =>
    block.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  /** A finger on the block with something of it in the hand, until the drop, which draws the canvas anew. */
  const carry = (/** @type {() => void} */ meanwhile) => {
    send(block, 'pointerdown');
    const ghost = canvas.appendChild(doc.createElement('div'));
    ghost.dataset.slot = 'agility-ghost';
    send(block, 'touchmove');
    meanwhile();
    canvas.addEventListener('pointerup', () => { draw(); }, { once: true });
    send(block, 'pointerup');
  };
  return { window, doc, canvas, block, seen, send, go, key, carry, onSaved };
}
/** @typedef {ReturnType<typeof chosen>} Me @typedef {Record<string, (me: Me) => void | Promise<void>>} Ways */

/** @type {Ways} */
const AUTHOR = {
  'a wheel': ({ window, send, go }) => {
    send(window, 'wheel');
    go();
  },
  async 'a wheel whose glide goes on for longer than the pause'({ window, send, go }) {
    send(window, 'wheel');
    for (let top = 90; top > 20; top -= 10) {
      go(top);
      await new Promise((done) => setTimeout(done, 50));
    }
    go();
  },
  async 'a finger, also after it has rested on the page'({ block, send, go }) {
    send(block, 'pointerdown');
    send(block, 'pointercancel');
    go(80);
    await rest();
    send(block, 'touchmove');
    go();
  },
  'a scroll key': ({ key, go }) => {
    key('PageDown');
    go();
  },
  async 'the scroll bar, held still at first'({ doc, send, go }) {
    Object.defineProperty(doc.documentElement, 'clientWidth', { value: 375 });
    send(doc.documentElement, 'pointerdown', { pointerType: 'mouse', clientX: 380 });
    send(doc.documentElement, 'pointerup', { pointerType: 'mouse', clientX: 380 });
    await rest();
    go();
  },
};
/** @type {Ways} */
const OTHER = {
  'a scroll nobody knows, as Find in page': ({ go }) => go(),
  async 'the browser’s, once the wheel is over'({ window, send, go }) {
    send(window, 'wheel');
    go(80);
    await rest();
    go();
  },
  'one after a key, though the wheel turned just before': ({ window, send, key, go }) => {
    send(window, 'wheel');
    key('Escape');
    go();
  },
  'one after a key that the editor took': ({ canvas, key, go }) => {
    canvas.addEventListener('keydown', (event) => event.preventDefault());
    key('ArrowDown');
    go();
  },
  'one after a press on the page itself': ({ doc, send, go }) => {
    Object.defineProperty(doc.documentElement, 'clientWidth', { value: 375 });
    for (const type of ['pointerdown', 'pointerup']) send(doc.documentElement, type, { clientX: 300 });
    go();
  },
};
for (const [ways, lifts, then] of /** @type {const} */ ([[AUTHOR, 0, 'the save leaves the page there'],
  [OTHER, 1, 'the save brings the block back']])) {
  for (const [what, act] of Object.entries(ways)) {
    test(`${what}: ${then}`, async (t) => {
      const me = chosen(t);
      await act(me);
      assert.deepEqual([me.seen.top, me.seen.lifts], [-400, 0]);
      me.onSaved();
      assert.equal(me.seen.lifts, lifts);
    });
  }
}

test('a chosen block carried by finger to the window’s edge, so that the page scrolls, comes into view', (t) => {
  const { seen, go, carry, onSaved } = chosen(t);
  carry(() => { go(); });
  assert.equal(seen.lifts, 1, 'at the drop');
  seen.top = 600;
  onSaved();
  assert.equal(seen.lifts, 2, 'and when the save pushes it');
});

test('a finger on the size handle of a block that the author scrolled half out brings it in', (t) => {
  const { window, seen, send, go, carry } = chosen(t);
  send(window, 'wheel');
  go(-20);
  carry(() => {});
  assert.equal(seen.lifts, 1);
});

test('a scroll of the editor’s own that brings the block in ends that the author had scrolled it away', (t) => {
  const { window, seen, send, go, key, onSaved } = chosen(t);
  send(window, 'wheel');
  go();
  key('Shift'); // nothing about the block
  go(100);
  seen.top = 600;
  onSaved();
  assert.equal(seen.lifts, 1);
});
