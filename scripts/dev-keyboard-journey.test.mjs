// One whole edit by keyboard only, as an author: insert five kinds of block, go from the new one to Check page,
// edit, reorder, apply in the inspector, delete, undo, reset and undo it, Check page and Publish request. Each step
// counts its key presses, and each place focus lands is checked: visible, in the window and not covered.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import {
  APPLY, CHECK, DELETE, EDITOR, FILTER, HINT, KINDS, MOD, MORE, NOTE, PAINT, PALETTE, PANEL, PUBLISH, SEEN, SKIP, TOP,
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
  const count = () => evaluate(`${EDITOR}.section.blocks.length`);
  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? ''`);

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
        assert.equal(await evaluate(is(`[data-block-id="${await evaluate(`${blockOf(kind)}.id`)}"]`)), true);
        if (kind === 'paragraph') await shot('1-paragraph-added');
        if (kind !== 'action') continue;
        // The Link URL hint shows whole above Apply (#487 left its last line under the row at 390).
        await press('Enter');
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

      // 3. Move the heading below the others: lift, arrows until it overlaps nothing, drop.
      await press(' ');
      assert.match(await note(), /^Lifted Heading “Opening hours”/);
      // The overlap is said as it begins and as it ends: the list, drawn last, ends it.
      for (let i = 0; i < 20 && !/List “[^”]*”\.$/.test(await note()); i++) await press('ArrowDown');
      assert.match(await note(), /^Row \d+, column \d+\. No longer overlaps .*List “[^”]*”\.$/);
      await press(' ');
      assert.match(await note(), /^Dropped Heading “Opening hours”/);
      await settled();
      assert.ok(await evaluate(`(() => {
        const top = (id) => document.querySelector('bp-agility [data-block-id="' + id + '"]')
          .getBoundingClientRect().top;
        return top('${heading}') > top(${blockOf('list')}.id);
      })()`), 'the heading now comes after the list');
      step('3 reorder');

      // 4. The quote's inspector: Enter opens it, Tab from the last field applies and stops on Apply.
      const quote = await evaluate(`${blockOf('quote')}.id`);
      await arrowTo(quote);
      await press('Enter');
      assert.equal(await evaluate(is(`${PANEL} textarea[name=quote]`)), true);
      await press('a', MOD);
      await type('Doors open at nine.');
      // Straight on while the text saves: every key is kept, and the Tab out applies once the save ends.
      await press('Tab');
      await type('The caretaker');
      await press('Tab');
      await wait(`${blockOf('quote')}.attribution === 'The caretaker'`);
      await settled();
      assert.equal(await evaluate(`${blockOf('quote')}.text`), 'Doors open at nine.');
      assert.equal(await evaluate(is(APPLY)), true, 'Tab stops on Apply, not on Delete block');
      assert.equal(await evaluate(`document.activeElement.getAttribute('aria-disabled')`), 'true');
      await shot('4-apply-focus');
      await press('Enter');
      assert.equal(await count(), 9, 'an Enter on the dimmed Apply deletes nothing');
      // Tab on from the sheet's Delete block lands below it, where the next panel is drawn, not higher up the window.
      // From 1660 px the inspector is a column beside the details: the next stop shows where the browser puts it.
      await press('Tab');
      assert.equal(await evaluate(is(DELETE)), true);
      const deleteTop = await evaluate(TOP);
      await press('Tab');
      await evaluate(PAINT);
      assert.equal(await evaluate(`!document.activeElement.closest('.inspector')`), true, 'Tab leaves the inspector');
      const nextTop = await evaluate(TOP);
      assert.ok(width > 1660 || nextTop > deleteTop, `the next stop is below Delete block (${nextTop} > ${deleteTop})`);
      await shot('4-tab-after-delete');
      // Shift+Tab comes back to the sheet's last control, Delete block, in view and on top.
      await press('Tab', 8);
      assert.equal(await evaluate(is(DELETE)), true, 'Shift+Tab comes back to Delete block');
      await shot('4-back-to-delete');
      await tabTo(APPLY, 8);
      await press('Escape');
      await wait(is(`[data-block-id="${quote}"]`));
      step('4 inspector and Apply');

      // 5–6. Delete it, then Undo brings it back with focus.
      await press('Delete');
      await wait(`${EDITOR}.section.blocks.length === 8`);
      await settled();
      assert.equal(await evaluate(is('[data-block-id]')), true, 'focus moves to a neighbour');
      step('5 delete');
      await press('z', MOD);
      await wait(`${EDITOR}.section.blocks.length === 9`);
      await settled();
      await wait(is(`[data-block-id="${quote}"]`));
      step('6 undo');

      // 7. Reset from More, then Undo reset: focus comes back to More both times, not to the whole editor.
      await tabTo(MORE, 8);
      await press('Enter');
      await wait(is('#reset [data-slot=button]'));
      await press('Enter');
      await wait(`document.activeElement?.textContent === 'Cancel'`);
      await press('Tab');
      await press('Enter');
      await wait(`${EDITOR}.section.blocks.length === 4`);
      await settled();
      await wait(is(MORE));
      await tabTo('#undo-reset [data-slot=button]');
      await press('Enter');
      await wait(`${EDITOR}.section.blocks.length === 9`);
      await settled();
      assert.equal(await evaluate(is(MORE)), true, 'Undo reset hands focus back to More');
      await shot('7-undo-reset-focus');
      step('7 reset and undo reset');

      // 8–9. Check page, then Publish request.
      await tabTo(CHECK, 8);
      await press('Enter');
      await wait(`document.getElementById('proof-state')?.textContent.startsWith('Clean')`);
      step('8 check page');
      await tabTo(PUBLISH);
      await press('Enter');
      // new blocks keep starter words: counted, never "ready"
      await wait(`/Checked: .*starter words.* block publishing/.test(document.body.innerText)`);
      step('9 publish request');
      assert.ok(counts['9 publish request'] <= 3, 'at most 2 presses from the result');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');
      t.diagnostic(`${width} ${scheme} key presses: ${JSON.stringify(counts)}`);
    });
  }
});
