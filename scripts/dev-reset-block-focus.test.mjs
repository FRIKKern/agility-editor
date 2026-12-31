// ⌘Z or ⌘⇧Z (here Ctrl+Z, Ctrl+Shift+Z) on a block right after Reset undoes or redoes it, and keeps the author's
// place: focus is on a block with its ring, the one it was on, or the first block when the reset removed that one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, SEEN, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
import { resetPage } from '../test-support/reset.mjs';

const BLOCK = (/** @type {string} */ id) => `bp-agility [data-slot=agility-block][data-block-id=${id}]`;
const MINE = { type: 'paragraph', id: 'mine', text: 'Mine.' };
const CTRL = 2, SHIFT = 8;

for (const [width, scheme] of /** @type {const} */ ([[1440, 'light'], [390, 'dark']])) {
  test(`⌘Z and ⌘⇧Z on a block after Reset leave focus on a block, ${width} ${scheme}`, {
    skip: !findChrome(), timeout: 90000,
  }, async (t) => {
    const { evaluate, click, chooseBlock, key, shot } = await openEditor(t, width, scheme, undefined,
      process.env.AGILITY_EVIDENCE_DIR);
    const wait = waiter(evaluate);
    const count = (/** @type {number} */ n) => wait(`!${EDITOR}.readOnly && ${EDITOR}.section.blocks.length === ${n}`);
    const status = () => evaluate(`document.getElementById('reset-status').textContent`);
    /** The block focus is on, and whether its ring is drawn, it is whole in the window and on top. */
    const place = async () => {
      await evaluate(PAINT);
      const at = 'document.activeElement?.getAttribute("data-block-id") ?? document.activeElement?.localName';
      return [await evaluate(at), ...(await evaluate(SEEN))];
    };
    const onBlock = async (/** @type {string} */ id) => {
      await evaluate(`document.querySelector('${BLOCK(id)}').scrollIntoView({ block: 'center' })`);
      await chooseBlock(BLOCK(id));
      await wait(`document.activeElement?.closest('${BLOCK(id)}') !== null`);
    };

    await evaluate(`${EDITOR}.apply([{ op: 'insert-after', afterId: 'a1', block: ${JSON.stringify(MINE)} }], 'Add')`);
    await count(5);
    await resetPage(evaluate, click);
    await count(4);

    // ⌘Z on p1: the page comes back, and focus is on p1 with its ring.
    await onBlock('p1');
    await key('z', 'KeyZ', CTRL);
    await count(5);
    await wait(`document.getElementById('reset-status').textContent.startsWith('Reset undone')`);
    assert.deepEqual(await place(), ['p1', true, true, true], 'Undo reset by keys keeps the block');
    await shot('reset-undone-on-block');

    // ⌘⇧Z on mine, which the reset removes: focus is on the first block with its ring.
    await onBlock('mine');
    await key('Z', 'KeyZ', CTRL | SHIFT);
    await count(4);
    assert.equal(await status(), 'Redid: reset the page.');
    assert.deepEqual(await place(), ['h1', true, true, true], 'Redo of Reset by keys lands on the first block');
    await shot('reset-redone-on-block');

    // ⌘Z again on a block that stays: h1.
    await key('z', 'KeyZ', CTRL);
    await count(5);
    assert.deepEqual(await place(), ['h1', true, true, true]);
  });
}
