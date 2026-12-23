// A page with no blocks, at 390, 768 and 1440, light and dark: the canvas says so in a clear box with Start again,
// the inspector says the same, and the keyboard reaches Start again from the bar above the canvas. Start again is
// Reset: its dialog says nothing is removed, and once the starting blocks are back, focus is on the first one.
// The next Tab after Start again is Go to Check page, whole and on top, beside a header that reads Not checked yet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, SEEN, SKIP, is, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const EMPTY = '[data-slot=agility-canvas-empty]';
const empty = (/** @type {any} */ section) => {
  section.blocks = [];
  for (const frame of Object.values(section.layout.frames)) if (frame.places) frame.places = {};
};

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`an empty page says what to do and Start again brings the blocks back, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const tab = await openEditor(t, width, scheme, empty, process.env.AGILITY_EVIDENCE_DIR);
      const { evaluate, send, shot } = tab;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await evaluate(PAINT);
      await shot('empty-page-load');
      const { press, presses } = keyboard(send);
      const wait = waiter(evaluate);
      await evaluate(`document.querySelector('ui-button[aria-label=Undo] [data-slot=button]').focus()`);
      while (presses() < 8 && !(await evaluate(is(`${EMPTY} *`)))) await press('Tab');
      assert.ok(await evaluate(is(`${EMPTY} ui-button [data-slot=button]`)), 'Tab from the bar reaches Start again');
      await evaluate(`document.activeElement.scrollIntoView({ block: 'nearest' })`);
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Start again: ring, whole in the window, on top');
      const box = await evaluate(`(() => {
        const box = document.querySelector('${EMPTY}'), canvas = box.parentElement;
        const b = box.getBoundingClientRect(), c = canvas.getBoundingClientRect();
        const ui = [box, ...document.querySelectorAll('[data-slot=agility-bar], #proof-summary, '
          + '[data-slot=agility-block-empty]')];
        const capped = ui.some(root => [root, ...root.querySelectorAll('[style]')].some(node =>
          /[0-9]ch/.test(node.style.maxInlineSize)));
        const words = box.querySelector('p').getBoundingClientRect();
        return { capped, gutter: canvas.style.getPropertyValue('--agility-gutter'),
          text: box.innerText.replace(/\\s+/g, ' '), tall: b.height >= 150, wide: b.width >= c.width - 20,
          centred: Math.abs((words.left + words.right) / 2 - (c.left + c.right) / 2) < 2,
          wideScroll: document.documentElement.scrollWidth > innerWidth };
      })()`);
      assert.deepEqual(box, {
        text: 'This page has no blocks yet. Start again brings back the starting blocks. Start again',
        capped: false, gutter: '', tall: true, wide: true, centred: true, wideScroll: false,
      });
      assert.equal(await evaluate(`document.querySelector('[data-slot=agility-block-empty]').textContent`),
        'This page has no blocks yet. Use Start again on the canvas to bring back the starting blocks.');
      assert.equal(await evaluate(`document.getElementById('proof-summary').textContent`),
        'This page has no blocks yet. There is nothing to check yet. '
        + 'Use Start again on the canvas to bring back the starting blocks.', 'Proof: nothing to check yet');
      await shot('empty-page');
      await press('Tab');
      assert.ok(await evaluate(is(SKIP)), 'the next Tab after the canvas is Go to Check page');
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Go to Check page: ring, whole, on top');
      assert.equal(await evaluate(`document.querySelector('nav [data-slot=agility-surface-parity]').innerText`),
        'Not checked yet');
      await shot('empty-go-to-check-page');
      await press('Tab', 8);
      assert.ok(await evaluate(is(`${EMPTY} ui-button [data-slot=button]`)), 'Shift+Tab is back on Start again');

      await press('Enter');
      await wait(`document.getElementById('reset-dialog').open === true`);
      assert.equal(await evaluate(`document.getElementById('reset-detail').textContent`),
        'The page has no blocks, so none are removed. Undo reset empties it again.');
      for (let i = 0; i < 4 && !(await evaluate(is('#reset-dialog [data-variant=destructive]'))); i++) {
        await press('Tab');
      }
      await press('Enter');
      await wait(`${EDITOR}.section.blocks.length === 4`);
      await wait(is('[data-slot=agility-block][data-block-id=h1]'));
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'the first block: ring, whole in the window, on top');
      assert.ok(await evaluate(`(() => {
        const r = document.activeElement.getBoundingClientRect();
        const sheet = document.querySelector('.inspector').getBoundingClientRect();
        return r.bottom <= sheet.top || r.top >= sheet.bottom;
      })()`), 'the inspector sheet covers none of the focused block');
      assert.equal(await evaluate(`document.getElementById('reset-status').textContent`),
        'The page is back to its 4 blocks. Undo reset brings back the empty page until you reload. '
          + '⌘Z (or Ctrl+Z) works too.');
      assert.equal(await evaluate(`document.querySelector('${EMPTY}')`), null);
      assert.ok(await evaluate(`document.querySelector('[data-slot=agility-canvas]')
        .style.getPropertyValue('--agility-gutter')`), 'restored blocks get the reader gutter back');
      await shot('empty-start-again');
    });
  }
}
