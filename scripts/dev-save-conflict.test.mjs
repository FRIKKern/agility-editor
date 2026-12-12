// A save the server refuses because the page changed in another tab: the save status says so plainly, Publish request
// waits for Load, Copy my edit puts the unsaved words on the clipboard and keeps focus, a Load that can't reach the
// server keeps the page and says why, Cancel loads nothing, and Load replaces the page and focuses its first block.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const CONFLICT = 'This page changed somewhere else, so your last edit wasn’t saved.';
const PUBLISH = 'ui-button[aria-label="Publish request"] [data-slot=button]';
const WRAP = '[data-slot=agility-conflict]';
const LOAD = '#load-newer [data-slot=button]';
const COPY = '#copy-edit [data-slot=button]';
const CONFIRM = 'ui-dialog-close[value=load] button';
const RUNS = [[390, 'dark'], [1440, 'light']];

for (const [width, scheme] of RUNS) {
  test(`a save refused for a newer version offers Copy my edit and Load at ${width} in ${scheme}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const server = await startDevServer(0);
    let tab, pid, port;
    t.after(async () => {
      try { if (tab) await Promise.race([tab.close(), pause(2000, undefined, { ref: false })]); }
      finally {
        try { await stopOwnedChrome(port, pid); }
        finally { await server.close(); }
      }
    });
    port = await freePort();
    assert.ok(port > 18000);
    pid = await startTestChrome(t, port);
    tab = await openTab(port, { timeoutMs: 15000 });
    const { send, evaluate, click, key } = tab;
    const wait = async (/** @type {string} */ expression) => {
      const deadline = performance.now() + 10000;
      do {
        if (await evaluate(expression)) return;
        await pause(40, undefined, { signal: t.signal });
      } while (performance.now() < deadline);
      assert.fail(`Waiting for ${expression}: ${await evaluate(`JSON.stringify({ rev: editor.rev,
        status: document.getElementById('draft-error').textContent, focus: document.activeElement?.outerHTML
          .slice(0, 100) })`)}`);
    };
    const shot = async (/** @type {string} */ name) => {
      if (!DIR) return;
      await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
    };
    const status = () => evaluate("document.getElementById('draft-error').textContent");
    const note = () => evaluate(`document.querySelector('${WRAP} [role=status]').textContent`);
    const focusIn = (/** @type {string} */ selector) => evaluate(
      `document.activeElement === document.querySelector(${JSON.stringify(selector)})`);
    const draft = async () => (await fetch(new URL('/api/draft', server.url))).json();
    // Enter as a keyboard types it: with its text, so the focused native button is pressed.
    const enter = async () => {
      const press = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...press });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...press });
    };

    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await send('Page.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: "Object.defineProperty(window, 'editor', { get: () => document.querySelector('bp-agility') });",
    });
    await send('Browser.grantPermissions', {
      origin: new URL(server.url).origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
    });
    assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
    await wait(`document.readyState === 'complete' && !!customElements.get('ui-button')
      && window.editor?.readOnly === false && editor.rev === '1'`);
    await send('Page.bringToFront');

    // Another tab saves first; this tab's edit is then refused for the newer version.
    const elsewhere = await draft();
    elsewhere.section.blocks[0].heading = 'Saved in another tab';
    const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(elsewhere) });
    assert.equal(put.status, 200);
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } })`),
      true);
    await wait(`editor.hasAttribute('draft-unsaved') && !editor.readOnly`);
    await evaluate("document.getElementById('draft-error').scrollIntoView({ block: 'center' })");
    await shot('01-conflict');
    assert.equal(await status(), CONFLICT);
    assert.equal(await evaluate(`document.querySelector('${WRAP}').hidden`), false);
    assert.equal(await evaluate("document.getElementById('retry-save').hidden"), true);
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').title`), 'Load the newer version first');
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').getAttribute('aria-disabled')`), 'true');
    assert.equal(await evaluate("document.querySelector('#check').hasAttribute('disabled')"), true);
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('${WRAP} [data-slot=button]')].map((b) => {
      const r = b.getBoundingClientRect();
      return [b.textContent, r.height >= 24, r.left >= 0 && r.right <= innerWidth];
    })`), [['Load the newer version', true, true], ['Copy my edit', true, true]]);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no sideways scroll');

    // Copy my edit, by keys: the unsaved heading's words, "Copied.", and focus stays on the button.
    await evaluate(`document.querySelector('${COPY}').focus()`);
    await enter();
    await wait(`document.querySelector('${WRAP} [role=status]').textContent !== ''`);
    assert.equal(await note(), 'Copied.');
    assert.equal(await focusIn(COPY), true);
    assert.equal(await evaluate('navigator.clipboard.readText()'), 'Typed here');
    await shot('02-copied');

    // A Load that can't reach the server keeps the page and the conflict, says why, and focus stays on Load.
    await evaluate(`(() => {
      const send = window.fetch;
      window.fetch = async (path, init) => {
        if (path !== '/api/draft' || init) return send(path, init);
        window.fetch = send;
        throw new TypeError('Failed to fetch');
      };
    })()`);
    await click(LOAD);
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    assert.match(await evaluate("document.querySelector('ui-dialog-content:not([hidden])').textContent"),
      /Load the newer version\?.*Your unsaved edit will be lost\. This can’t be undone\./s);
    await shot('03-confirm');
    console.log('PROBE', await evaluate("[...document.querySelectorAll('ui-dialog')].map((d) => d.outerHTML.slice(0, 1500)).join('\\n')"));
    await click(CONFIRM);
    await wait(`/^Could not load the newer version/.test(document.getElementById('draft-error').textContent)`);
    assert.match(await status(), /The page is unchanged\. Couldn’t reach the editor’s server\./);
    await wait(`document.activeElement === document.querySelector('${LOAD}')`);
    assert.equal(await evaluate("editor.section.blocks[0].heading"), 'Typed here');
    await shot('04-load-failed');

    // Esc closes the confirm with nothing loaded, and focus goes back to Load.
    await enter();
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    await key('Escape');
    await wait(`!document.querySelector('ui-dialog-content:not([hidden])')
      && document.activeElement === document.querySelector('${LOAD}')`);
    assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Typed here', 'nothing loaded');

    // Load: the server's newer page, focus on its first block, the conflict gone, and the next edit saves.
    await enter();
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    await click(CONFIRM);
    await wait(`editor.section.blocks[0].heading === 'Saved in another tab' && !editor.readOnly`);
    await wait("document.activeElement?.closest('[data-block-id]')?.dataset.blockId === 'h1'");
    assert.equal(await evaluate('editor.section.blocks[0].heading'), 'Saved in another tab');
    assert.equal(await status(), '');
    assert.equal(await evaluate(`document.querySelector('${WRAP}').hidden`), true);
    assert.equal(await evaluate("editor.hasAttribute('draft-unsaved')"), false);
    assert.equal(await evaluate(`document.querySelector('${PUBLISH}').title`), 'Run Check page first');
    await shot('05-loaded');
    assert.equal(await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed again' } })`),
      true);
    for (let tries = 0; (await draft()).section.blocks[0].heading !== 'Typed again'; tries++) {
      assert.ok(tries < 100, 'the edit after Load saves');
      await pause(50);
    }
    await wait("!editor.readOnly && !editor.hasAttribute('draft-unsaved')");
  });
}
