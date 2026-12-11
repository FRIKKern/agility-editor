// One whole edit by keyboard only, as an author: insert five kinds of block, edit, reorder, apply in the inspector,
// delete, undo, reset and undo it, Check page and Publish request. Each step counts its key presses, and each place
// focus lands is checked: visible, in the window and not covered.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const NOTE = 'bp-agility [data-slot=agility-key-note]';
const PALETTE = '[data-slot=agility-block-popover] [data-slot=popover-trigger]';
const FILTER = '[data-slot=agility-block-palette] input';
const PANEL = '[data-slot=agility-block-inspector]';
const APPLY = `${PANEL} ui-button[aria-label=Apply] [data-slot=button]`;
const MORE = '#more ui-popover-trigger button';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const MOD = process.platform === 'darwin' ? 4 : 2;
const KINDS = [['hea', 'heading'], ['par', 'paragraph'], ['quo', 'quote'], ['act', 'action'], ['lis', 'list']];
const CODES = { Home: 36, Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowUp: 38, ArrowDown: 40, Delete: 46, '.': 190 };

const is = (/** @type {string} */ selector) => `!!document.activeElement?.matches(${JSON.stringify(selector)})`;
const blockOf = (/** @type {string} */ type) => `${EDITOR}.section.blocks.findLast((b) => b.type === '${type}')`;
// Where focus is: [ring drawn by keyboard, whole height in the window, nothing painted over its centre].
const SEEN = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 12));
  return [el.matches(':focus-visible'), r.top >= 0 && r.bottom <= innerHeight && r.height > 0,
    !!hit && (el.contains(hit) || hit.contains(el))];
})()`;

test('a whole edit by keyboard only: every step is reached, said and kept in view', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send } = tab;
  const wait = async (/** @type {string} */ condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      if (Date.now() < deadline) continue;
      const focus = await evaluate('document.activeElement?.outerHTML.slice(0, 160)');
      assert.fail(`${condition} never held; focus on ${focus}`);
    }
  };
  const settled = () => wait(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`);
  let presses = 0;
  const press = async (/** @type {string} */ key, modifiers = 0) => {
    presses++;
    const letter = /^[a-z]$/i.test(key);
    const code = letter ? `Key${key.toUpperCase()}` : key === ' ' ? 'Space' : key === '.' ? 'Period' : key;
    const windowsVirtualKeyCode = letter ? key.toUpperCase().charCodeAt(0) : CODES[key];
    const text = modifiers & ~8 ? undefined : key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    const commands = key === 'a' && modifiers === MOD ? ['SelectAll'] : undefined;
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, text, commands });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  const type = async (/** @type {string} */ words) => {
    for (const ch of words) await press(ch, /[A-Z]/.test(ch) ? 8 : 0);
  };
  const tabTo = async (/** @type {string} */ selector, modifiers = 0) => {
    for (let i = 0; i < 40 && !(await evaluate(is(selector))); i++) await press('Tab', modifiers);
    assert.equal(await evaluate(is(selector)), true, `Tab reached ${selector}`);
  };
  // Arrows follow the drawn order, which a move on the grid changes: Home, then down to the block.
  const arrowTo = async (/** @type {string} */ id) => {
    await press('Home');
    for (let i = 0; i < 12 && !(await evaluate(is(`[data-block-id="${id}"]`))); i++) await press('ArrowDown');
    const at = await evaluate('document.activeElement?.dataset.blockId ?? document.activeElement?.localName');
    assert.equal(await evaluate(is(`[data-block-id="${id}"]`)), true, `arrows reached ${id}, not ${at}`);
  };
  const count = () => evaluate(`${EDITOR}.section.blocks.length`);
  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? ''`);

  const runs = /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1440, 'light'], [1440, 'dark']]);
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
      let from = presses;
      const step = (/** @type {string} */ name) => { counts[name] = presses - from; from = presses; };
      const shot = async (/** @type {string} */ name) => {
        assert.deepEqual(await evaluate(SEEN), [true, true, true], `${name}: focus shows, whole and on top`);
        const dir = process.env.AGILITY_EVIDENCE_DIR;
        if (!dir) return;
        await mkdir(dir, { recursive: true });
        await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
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
      }
      step('1 insert five');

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
      // An overlap is said once as it begins and once as it ends; the list, drawn last, is the last one to end.
      for (let i = 0; i < 20 && !/No longer overlaps .*List/.test(await note()); i++) await press('ArrowDown');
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
      await press('Tab');
      await wait(`${blockOf('quote')}.text === 'Doors open at nine.'`);
      await settled();
      await type('The caretaker');
      await press('Tab');
      await wait(`${blockOf('quote')}.attribution === 'The caretaker'`);
      await settled();
      assert.equal(await evaluate(is(APPLY)), true, 'Tab stops on Apply, not on Delete block');
      assert.equal(await evaluate(`document.activeElement.getAttribute('aria-disabled')`), 'true');
      await shot('4-apply-focus');
      await press('Enter');
      assert.equal(await count(), 9, 'an Enter on the dimmed Apply deletes nothing');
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
      await tabTo('#check [data-slot=button]', 8);
      await press('Enter');
      await wait(`document.getElementById('proof-state')?.textContent.startsWith('Clean')`);
      step('8 check page');
      await tabTo(PUBLISH, 8);
      await press('Enter');
      await wait(`/passed Check page and is ready to publish/.test(document.body.innerText)`);
      step('9 publish request');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');
      t.diagnostic(`${width} ${scheme} key presses: ${JSON.stringify(counts)}`);
    });
  }
});
