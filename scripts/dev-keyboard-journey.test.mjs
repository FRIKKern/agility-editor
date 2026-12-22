// One whole edit by keyboard only, as an author: insert five kinds of block, go from the new one to Check page,
// edit, reorder, apply in the inspector, delete, undo, reset and undo it, Check page and Publish request. Each step
// counts its key presses, and each place focus lands is checked: visible, in the window and not covered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { finishKeyboardEdit } from '../test-support/keyboard-journey-finish.mjs';
import { findChrome } from './lib/chrome.mjs';
import {
  CHECK, EDITOR, FILTER, HINT, KINDS, MOD, PAINT, PALETTE, PANEL, SEEN, SKIP,
  blockOf, is, keyboard, waiter,
} from './lib/keyboard-journey.mjs';

test('a whole edit by keyboard only: every step is reached, said and kept in view', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const tab = await journeyTab(t);
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const settled = () => wait(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`);
  const { press, type, presses } = keyboard(send);
  const tabTo = async (/** @type {string} */ selector, modifiers = 0) => {
    for (let i = 0; i < 40 && !(await evaluate(is(selector))); i++) await press('Tab', modifiers);
    assert.equal(await evaluate(is(selector)), true, `Tab reached ${selector}`);
  };
  // Arrows follow the drawn order: Home, then down to the block.
  const arrowTo = async (/** @type {string} */ id) => {
    await press('Home');
    for (let i = 0; i < 12 && !(await evaluate(is(`[data-block-id="${id}"]`))); i++) await press('ArrowDown');
    const at = await evaluate('document.activeElement?.dataset.blockId ?? document.activeElement?.localName');
    assert.equal(await evaluate(is(`[data-block-id="${id}"]`)), true, `arrows reached ${id}, not ${at}`);
  };

  const runs = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [768, 'light'], [768, 'dark'],
    [1440, 'light'], [1440, 'dark'], [1680, 'light'], [1680, 'dark']]);
  for (const [width, scheme] of runs) {
    await t.test(`${width} ${scheme}`, async () => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      const body = JSON.stringify({ section: createM1Page(), fields: [] });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
      await wait(`${EDITOR}.frame === '${width < 500 ? 'compact' : 'wide'}'`);
      await evaluate('document.fonts.ready.then(() => true)');
      const counts = /** @type {Record<string, number>} */ ({});
      let from = presses();
      const step = (/** @type {string} */ name) => { counts[name] = presses() - from; from = presses(); };
      const shot = async (/** @type {string} */ name) => {
        assert.deepEqual(await evaluate(SEEN), [true, true, true], `${name}: focus shows, whole and on top`);
        await saveEvidence(tab, `${name}-${width}-${scheme}`);
      };

      // 1. Five kinds of block, each by its first letters in + Block's filter and Enter. "par" is a Paragraph.
      for (const [i, [letters, kind]] of KINDS.entries()) {
        await tabTo(PALETTE, i ? 8 : 0);
        await press('Enter');
        assert.equal(await evaluate(is(FILTER)), true);
        await type(letters);
        await press('Enter');
        await wait(`${EDITOR}.section.blocks.length === ${5 + i}`);
        await settled();
        assert.equal(await evaluate(`${EDITOR}.section.blocks.at(-1).type`), kind, `"${letters}" adds a ${kind}`);
        const added = `[data-block-id="${await evaluate(`${blockOf(kind)}.id`)}"]`;
        // Its first words are open for typing: a List's in Block content, the others' where they stand.
        const words = kind === 'list' ? `${PANEL} [name=list-item]` : `${added} [data-slot=agility-text]`;
        assert.equal(await evaluate(is(words)), true, `the ${kind} is ready for typing`);
        await press('Escape');
        assert.equal(await evaluate(is(added)), true);
        if (kind === 'paragraph') await shot('1-paragraph-added');
        if (kind !== 'action') continue;
        // The Link URL hint shows whole above Apply (#487 left its last line under the row at 390).
        await press('F2');
        await press('Tab');
        assert.equal(await evaluate(is(`${PANEL} textarea[name=href]`)), true);
        await evaluate(PAINT);
        assert.deepEqual(await evaluate(HINT), [true, true], 'the Link URL hint ends above Apply, on top');
        await shot('1-link-url-hint');
        // Emptied, its error shows at once, whole above Apply too. Escape puts the address back.
        await press('a', MOD);
        await press('Delete');
        await wait(`/cannot be empty/.test(document.activeElement.closest('ui-field').innerText)`);
        await evaluate(PAINT);
        assert.deepEqual(await evaluate(HINT), [true, true], 'the empty-URL error ends above Apply, on top');
        await shot('1-link-url-empty');
        await press('Escape');
        await wait(is(`[data-block-id="${await evaluate(`${blockOf('action')}.id`)}"]`));
      }
      step('1 insert five');

      // From the new list to Check page: one Tab to "Go to Check page", drawn at the inspector's top, and Enter.
      // Before the first check the header's summary says "Not checked yet". Then back to the list, not counted.
      const list = `[data-block-id="${await evaluate(`${blockOf('list')}.id`)}"]`;
      assert.equal(await evaluate(is(list)), true);
      await press('Tab');
      assert.equal(await evaluate(is(SKIP)), true, 'one Tab from the canvas reaches Go to Check page');
      await shot('1-go-to-check-page');
      await press('Enter');
      assert.equal(await evaluate(is(CHECK)), true, 'Enter puts focus on Check page');
      const summary = `document.querySelector('nav [data-slot=agility-surface-parity]').innerText`;
      assert.equal(await evaluate(summary), 'Not checked yet', 'the header says what its state means');
      await shot('1-check-page-focus');
      step('1 block to Check page');
      assert.ok(counts['1 block to Check page'] <= 3, 'Check page is at most 3 presses from a block');
      await tabTo(list);
      from = presses();

      // 2. Edit the new heading's words in place.
      const heading = await evaluate(`${blockOf('heading')}.id`);
      await arrowTo(heading);
      await press('Enter');
      assert.equal(await evaluate(is('[data-slot=agility-text]')), true);
      await press('a', MOD);
      await type('Opening hours');
      await press('Enter');
      await wait(`${blockOf('heading')}.heading === 'Opening hours'`);
      await settled();
      assert.equal(await evaluate(is(`[data-block-id="${heading}"]`)), true);
      step('2 edit words');

      await finishKeyboardEdit({ width, heading, evaluate, wait, settled, press, type, tabTo, arrowTo,
        step, shot, counts });
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');
      t.diagnostic(`${width} ${scheme} key presses: ${JSON.stringify(counts)}`);
    });
  }
});
