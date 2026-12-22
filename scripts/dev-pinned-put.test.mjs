// The page stays where it was last put, in a long article in headless Chrome: once a block is chosen and the author, or
// another part of the page, has scrolled on, nothing moves the article: not a frame later, not as a save lands, and not
// while a block is held.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { lookName } from '../test-support/dev-looks.mjs';
import { block, EDITOR, writer } from '../test-support/pinned-tools.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const WIDE = /** @type {Look} */ ([1440, 'wide', 'light', 16]);
const PHONE = /** @type {Look} */ ([390, 'compact', 'light', 16]);

for (const look of [WIDE, PHONE]) {
  test(`at ${lookName(look)} the page stays where it was last put, also as a save lands during a drag`, {
    skip, timeout: 120000,
  }, async (t) => {
    const me = await writer(t, look), { evaluate, send } = me;
    /** Where the article stands in the window in each of twenty frames after `act`. Not scrollY: "Saving…" comes and
     * goes above the canvas, and the browser scrolls by as much to hold the article still. @param {string} act */
    const frames = (act) => evaluate(`(async () => { ${act}; const seen = new Set();
      for (let i = 0; i < 20; i++) { seen.add(Math.round(${block('p5-3')}.getBoundingClientRect().top));
        await new Promise((done) => requestAnimationFrame(done)); }
      return [...seen]; })()`);
    const put = `scrollBy({ top: ${block('p5-3')}.getBoundingClientRect().top - 20, behavior: 'instant' })`;
    const edit = (/** @type {string} */ id) => `${EDITOR}.apply({ op: 'patch-block', id: '${id}',
      set: { text: 'Changed ' + performance.now() } }, 'Changed words')`;
    await me.choose('p7-1');
    // The block's first line ends under the strip each time: that is where the last word put it.
    deepEqual(await frames(`${EDITOR}.focusBlock('p5-3'); ${put}`), [20], 'after a block is chosen');
    await me.wait(`!${EDITOR}.readOnly`);
    deepEqual(await frames(`${edit('p9-1')}; ${put}`), [20], 'after an edit');
    await me.wait(`!${EDITOR}.readOnly`);
    await evaluate(`(() => { const real = fetch; window.fetch = async (path, init) => {
      if (init?.method) await new Promise((done) => setTimeout(done, 500));
      return real(path, init); }; })()`);
    const { rev } = await me.draft();
    await evaluate(`${edit('p9-1')}; ${put}`);
    const { x, y } = await evaluate(`(() => { const { left, right, top, bottom } = ${block('p5-3')}
      .getBoundingClientRect(); return { x: (left + right) / 2, y: bottom - 12 }; })()`);
    const mouse = (/** @type {string} */ type, /** @type {number} */ at, buttons = 1) =>
      send('Input.dispatchMouseEvent', { type, x, y: at, buttons, button: 'left', clickCount: 1 });
    await mouse('mousePressed', y);
    await mouse('mouseMoved', y + 60);
    await me.saved(rev);
    const during = await frames('');
    await mouse('mouseMoved', y);
    await mouse('mouseReleased', y, 0);
    deepEqual(during, [20], 'while the block is held');
  });
}
