// A save that fails while Apply waits for it: the Apply is not run on the page the server doesn't have, the words
// stay in the field, and the author reads why beside Apply, in view and on top. Retry save, then Apply, applies them.
// While the save has failed, Check page is held, and so is Go to Check page after the canvas: still a Tab stop.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { EDITOR, MOD, PAINT, SEEN, SKIP, is, keyboard } from './lib/keyboard-journey.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const APPLY = `${PANEL} ui-button[aria-label=Apply] [data-slot=button]`;
const NOTE = `${PANEL} [data-slot=agility-inspector-wait-note]`;
const LINK = `${EDITOR}.section.blocks.find((b) => b.id === 'a1')`;
// Each PUT of the draft waits while a gate is set; the gate opens with true to fail it as a lost connection does.
const GATE = `window.gate = null;
  const fetched = fetch;
  window.fetch = async (url, init) => {
    if (window.gate && init?.method === 'PUT' && String(url).endsWith('/api/draft')) {
      window.held = true;
      if (await window.gate) throw new TypeError('Failed to fetch');
    }
    return fetched(url, init);
  };`;
// [the note shows, whole in the window, on top at its first line, and it overlaps no control or the focus]
const NOTE_SEEN = `(() => {
  const note = document.querySelector('${NOTE}'), r = note.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + 4, r.top + 8);
  const meets = (b) => b.width && b.height && b.left < r.right && r.left < b.right
    && b.top < r.bottom && r.top < b.bottom;
  const controls = [...document.querySelectorAll('a[href], button, input, textarea, [tabindex]')]
    .filter((c) => !note.contains(c) && !c.contains(note) && meets(c.getBoundingClientRect()));
  return [!note.hidden, r.top >= 0 && r.bottom <= innerHeight && r.height > 0, !!hit && note.contains(hit),
    controls.length === 0];
})()`;

test('a save that fails while Apply waits: nothing applied on top, the words kept, and why said beside Apply', {
  skip: !findChrome(), timeout: 180000,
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
      const seen = await evaluate(`JSON.stringify({ focus: document.activeElement?.outerHTML.slice(0, 120),
        error: document.getElementById('draft-error')?.textContent, href: ${LINK}?.href,
        note: document.querySelector('${NOTE}')?.textContent })`);
      assert.fail(`${condition} never held; saw ${seen}`);
    }
  };
  const { press, type } = keyboard(send);
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: GATE });

  for (const [width, scheme] of /** @type {const} */ ([[390, 'light'], [390, 'dark'], [1680, 'light'],
    [1680, 'dark']])) {
    await t.test(`${width} ${scheme}`, async () => {
      await send('Page.navigate', { url: 'about:blank' });
      await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      const body = JSON.stringify({ section: createM1Page(), fields: [] });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
      await evaluate('document.fonts.ready.then(() => true)');
      const before = await evaluate(`${LINK}.href`);

      // The link's words, then its URL while that save is held, then Apply: it waits for the save.
      await evaluate(`${EDITOR}.focusBlock('a1')`);
      await press('Enter');
      assert.equal(await evaluate(is(`${PANEL} input[name=label]`)), true);
      await press('a', MOD);
      await type('Opening hours');
      await evaluate(`window.gate = new Promise((done) => { window.release = done; }); true`);
      await press('Tab');
      await wait('window.held === true');
      for (let i = 0; i < 4 && !(await evaluate(is(`${PANEL} textarea[name=href]`))); i++) await press('Tab');
      assert.equal(await evaluate(is(`${PANEL} textarea[name=href]`)), true, 'Tab goes on to Link URL');
      await press('a', MOD);
      await type('https://example.org/');
      for (let i = 0; i < 6 && !(await evaluate(is(APPLY))); i++) await press('Tab');
      assert.equal(await evaluate(is(APPLY)), true, 'Tab reaches Apply');
      await press('Enter');
      assert.equal(await evaluate(`${LINK}.href`), before, 'Apply waits while the save runs');

      // The save fails: the Apply that waited is not run, and the author is told so beside Apply.
      await evaluate('window.release(true); true');
      await wait(`/^Draft not saved\\./.test(document.getElementById('draft-error').textContent)`);
      await wait(`!document.querySelector('${NOTE}').hidden`);
      await evaluate(PAINT);
      assert.equal(await evaluate(`document.querySelector('${NOTE}').textContent`),
        'Not applied: the edit before it didn’t save. Your words are still here. Apply them once it saves.');
      assert.equal(await evaluate(`${LINK}.href`), before, 'nothing is applied on top of the failed save');
      const url = await evaluate(`document.querySelector('${PANEL} textarea[name=href]').value`);
      assert.equal(url, 'https://example.org/', 'the words stay in the field');
      assert.equal(await evaluate(is(APPLY)), true, 'focus stays on Apply');
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'Apply shows, whole and on top');
      assert.deepEqual(await evaluate(NOTE_SEEN), [true, true, true, true], 'the note shows, on top, covering nothing');
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (dir) {
        await mkdir(dir, { recursive: true });
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `3-save-failed-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      }
      await evaluate(`${EDITOR}.focusBlock('a1')`);
      await press('Tab');
      assert.equal(await evaluate(is(SKIP)), true, 'Go to Check page is still the Tab stop after the canvas');
      assert.equal(await evaluate(`document.activeElement.getAttribute('aria-disabled')`), 'true', 'held');
      await press('Enter');
      assert.equal(await evaluate(is(SKIP)), true, 'Enter on it does nothing while Check page is held');
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(SEEN), [true, true, true], 'held, it still shows whole and on top');
      if (dir) {
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `3-save-failed-skip-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      }

      // Retry save works now and says so; the note goes, and Apply applies the kept words.
      await evaluate(`window.gate = null; document.querySelector('#retry-save [data-slot=button]').click(); true`);
      await wait(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`);
      if (dir) {
        await evaluate("document.getElementById('draft-error').scrollIntoView({ block: 'center' })");
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `4-saved-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      }
      assert.equal(await evaluate("document.getElementById('draft-error').textContent"), 'Saved.');
      assert.equal(await evaluate(`document.querySelector('${NOTE}').hidden`), true);
      await evaluate(`document.querySelector('${APPLY}').focus()`);
      await press('Enter');
      await wait(`${LINK}.href === 'https://example.org/'`);
      assert.equal(await evaluate(`${LINK}.label`), 'Opening hours');
    });
  }
});
