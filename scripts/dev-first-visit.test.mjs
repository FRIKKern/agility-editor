// A first visit in headless Chrome at 390 and 1440, light and dark: Proof says what Check page does before it runs,
// the inspector says how to change words on the canvas, and a new paragraph opens with advice on how the edit ends.
// The note covers neither the box nor a control. A double-click or Enter opens the box again with that description.
// Emptied, it refuses to save. Set AGILITY_EVIDENCE_DIR to save each look as <step>-<width>-<scheme>.png.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { journeyTab, saveEvidence } from '../test-support/journey-tab.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, PAINT, SEEN, is, keyboard, waiter } from './lib/keyboard-journey.mjs';

const PALETTE = '[data-slot=agility-block-popover] [data-slot=popover-trigger]';
const TEXT = '[data-slot=agility-text]';
const NOTE = 'document.querySelector("[data-slot=agility-key-note]")?.textContent ?? ""';
const ABOUT = 'document.activeElement.getAttribute("aria-description")';
const PROOF = 'Run Check page to test this page at 5 widths and in Email and Terminal. Its result shows here.';
const EMPTY = 'Choose a block to edit it here. Click its words to write in the page.';
const ENDS = `Esc or ${process.platform === 'darwin' ? '⌘' : 'Ctrl+'}Enter saves. `
  + 'Enter splits or adds a paragraph. Shift+Enter adds a line.';
// The controls outside the canvas the note meets, by name: none may be under it.
const UNDER = `(() => {
  const note = document.querySelector('[data-slot=agility-key-note]'), r = note.getBoundingClientRect();
  const canvas = document.querySelector('[data-slot=agility-canvas]');
  const meets = (b) => r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom;
  return [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((c) => !canvas.contains(c) && !c.contains(canvas) && meets(c.getBoundingClientRect()))
    .map((c) => (c.textContent || c.getAttribute('aria-label') || c.localName).trim());
})()`;

test('a first visit is told what Proof and the inspector are for, and how a text edit on the canvas ends', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  // By touch the note shows no advice about keys.
  const tab = await journeyTab(t, { mouse: true });
  const { evaluate, send, server } = tab;
  const wait = waiter(evaluate);
  const text = (/** @type {string} */ selector) => evaluate(`document.querySelector('${selector}')?.textContent`);
  const { press, type } = keyboard(send);
  const mouse = async (/** @type {number[]} */ [x, y], count = 1) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (let c = 1; c <= count; c++) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: c });
      }
    }
  };
  const middle = (/** @type {string} */ selector) => evaluate(`(() => {
    const el = document.querySelector('${selector}');
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return [r.left + Math.min(r.width / 2, 24), r.top + Math.min(r.height / 2, 10)];
  })()`);

  for (const [width, scheme] of /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1440, 'light'],
    [1440, 'dark']])) {
    await t.test(`${width} ${scheme}`, async () => {
      const look = `${width}-${scheme}`;
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      const body = JSON.stringify({ section: createM1Page(), fields: [] });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
      await evaluate('document.fonts.ready.then(() => true)');
      await evaluate('localStorage.clear()'); // Each of these is a first visit.

      // 1. Before any check, Proof and the inspector say what they are for.
      assert.equal(await text('#proof-state'), 'Not checked yet');
      assert.equal(await text('#proof-summary'), PROOF);
      assert.equal(await text('[data-slot=agility-block-empty]'), EMPTY);
      await evaluate(`document.getElementById('proof-status').scrollIntoView({ block: 'center' })`);
      await saveEvidence(tab, `1-proof-unchecked-${look}`);

      // 2. + Block, Paragraph: the new text opens. On a phone + Block goes away with the page.
      await evaluate('scrollTo(0, 0)');
      await mouse(await middle(PALETTE));
      await wait(`!!document.querySelector('[data-slot=agility-block-palette]')?.checkVisibility()`);
      await evaluate(`[...document.querySelectorAll('[data-slot=agility-block-palette] *')]
        .filter((el) => el.textContent.trim() === 'Paragraph').at(-1).setAttribute('data-first-visit', '')`);
      await mouse(await middle('[data-first-visit]'));
      await wait(`${EDITOR}.section.blocks.length === 5`);
      const id = await evaluate(`${EDITOR}.section.blocks.at(-1).id`);
      const block = `bp-agility [data-block-id="${id}"]`;
      await wait(is(`${block} ${TEXT}`));

      // 3. The first opening says how the edit ends, over neither the box nor a control.
      assert.equal(await evaluate(NOTE), 'Added Paragraph. ' + ENDS);
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'the box shows, whole and on top');
      assert.deepEqual(await evaluate(UNDER), [], 'the note covers no control');
      await saveEvidence(tab, `3-edit-hint-${look}`);

      await press('Escape');
      await wait(is(block));
      await mouse(await middle(`${block} > *`), 2);
      await wait(is(`${block} ${TEXT}`));
      assert.deepEqual([await evaluate(NOTE), await evaluate(ABOUT)], ['', ENDS]);

      // 4. Typed words saved by the keys the note names; the note goes.
      await press('a', MOD);
      await type('Opening hours');
      await press('Enter', MOD);
      await wait(`${EDITOR}.section.blocks.at(-1).text === 'Opening hours'`);
      await wait(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`);
      await wait(is(block));
      assert.equal(await evaluate(NOTE), '', 'the note goes once the edit ends');

      // 5. By keyboard, Enter on the block opens the box again. How it ends has been shown once, and is now only its
      // description. Emptied, the box refuses to save and stays open, marked; Esc puts the words back.
      await press('Enter');
      await wait(is(TEXT));
      assert.deepEqual([await evaluate(NOTE), await evaluate(ABOUT)], ['', ENDS]);
      await press('a', MOD);
      await press('Delete');
      await press('Enter', MOD);
      await wait(`document.activeElement.getAttribute('aria-invalid') === 'true'`);
      assert.equal(await evaluate(ABOUT), ENDS);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'the emptied box shows, whole and on top');
      assert.deepEqual(await evaluate(UNDER), [], 'the note covers no control');
      await saveEvidence(tab, `5-edit-empty-${look}`);
      await press('Escape');
      await wait(is(block));
      assert.equal(await evaluate(NOTE), '');
    });
  }
});
