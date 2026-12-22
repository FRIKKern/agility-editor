// Apply pressed while a save is on its way is taken at once, and goes with the next save. If the first save fails, the
// page keeps both edits and says they aren't saved, and Retry save stores both.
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

test('a save that fails after Apply was pressed during it: both edits stay, unsaved, and Retry save stores both', {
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

      // The link's words, then its URL while that save is held, then Apply: it's taken at once.
      await evaluate(`${EDITOR}.focusBlock('a1')`);
      await press('F2');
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
      assert.equal(await evaluate(`${LINK}.href`), 'https://example.org/', 'Apply is taken during the save');

      // The save fails: both edits stay on the page, which says they aren't saved.
      await evaluate('window.release(true); true');
      await wait(`/^Draft not saved\\./.test(document.getElementById('draft-error').textContent)`);
      await evaluate(PAINT);
      assert.deepEqual(await evaluate(`[${LINK}.label, ${LINK}.href]`), ['Opening hours', 'https://example.org/']);
      assert.equal(await evaluate(`${EDITOR}.hasAttribute('draft-unsaved')`), true);
      assert.equal(await evaluate(`document.querySelector('${NOTE}').hidden`), true, 'nothing waits, so no note');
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

      // Retry save works now, says so and stores both.
      await evaluate(`window.gate = null; document.querySelector('#retry-save [data-slot=button]').click(); true`);
      await wait(`${EDITOR}.readOnly === false && !${EDITOR}.hasAttribute('draft-unsaved')`);
      if (dir) {
        await evaluate("document.getElementById('draft-error').scrollIntoView({ block: 'center' })");
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `4-saved-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
      }
      assert.equal(await evaluate("document.getElementById('draft-error').textContent"), 'Saved.');
      const { section } = await (await fetch(new URL('/api/draft', server.url))).json();
      const { label, href } = section.blocks.find((/** @type {any} */ b) => b.id === 'a1');
      assert.deepEqual([label, href], ['Opening hours', 'https://example.org/']);
    });
  }
});
