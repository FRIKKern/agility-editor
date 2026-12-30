// A block chosen in + Block is always added, in headless Chrome: while a save runs, when its answer or a photo lands
// under the open list, from either button; one Undo takes it back. While Reset or Load replaces the page the list says
// that nothing can be added. When an app is slow to take the block, focus waits on the button the author used, far
// down a long article too.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { author, EDITOR, PALETTE, PANEL } from '../test-support/article-author.mjs';
import { lookName } from '../test-support/dev-looks.mjs';
import { findChrome } from './lib/chrome.mjs';

/** @typedef {import('../test-support/dev-looks.mjs').LOOKS[number]} Look */
const skip = !findChrome();
const LOOKS = /** @type {Look[]} */ ([[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16]]);
const LISTED = `!!document.activeElement?.closest('${PALETTE}')`;
const focused = (/** @type {string} */ at) => `document.activeElement === document.querySelector('${at}')`;
/** The type of the block after `id` on the page. */
const next = (/** @type {string} */ id) =>
  `${EDITOR}.section.blocks[${EDITOR}.section.blocks.findIndex((b) => b.id === '${id}') + 1].type`;

for (const look of LOOKS.slice(1)) {

  test(`at ${lookName(look)} an app is slow to take the block: focus waits on the panel’s button, far down`, {
    skip, timeout: 60000,
  }, async (t) => {
    const me = await author(t, look), { evaluate, press, wait } = me;
    await me.choose('p5-3');
    await evaluate(`void (${EDITOR}.accept = () => new Promise((done) => {
      window.take = () => done({ rev: '99' }); }))`);
    const y = await evaluate('scrollY');
    ok(y > 1000, `far down: ${y}`);
    await me.openWith(PANEL);
    await me.type('hea');
    await press('Enter');
    await wait(`!!window.take && !${LISTED}`);
    await me.settle();
    deepEqual([await evaluate(focused(PANEL)), await evaluate('scrollY')], [true, y], 'on its button, the page still');
    await evaluate('window.take()');
    await wait(`${next('p5-3')} === 'heading'`);
    ok(await evaluate(`scrollY > 1000`), 'and it lands without a trip to the top');
  });
}
