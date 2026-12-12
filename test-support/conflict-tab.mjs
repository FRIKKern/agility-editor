// The standalone dev page in an owned headless Chrome, for a save conflict: a second tab's save is a PUT from here.
// The server, Chrome and the tab stop in the test's teardown, also when it fails or times out.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { startDevServer } from '../scripts/dev.mjs';
import { startTestChrome, stopOwnedChrome } from '../scripts/lib/chrome.mjs';
import { freePort, openTab } from '../src/element/chrome-harness.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const WRAP = '[data-slot=agility-conflict]';

/** The dev page in an owned Chrome at `width`, with `px` text; all of it stops in teardown.
 * @param {import('node:test').TestContext} t @param {number} width @param {string} scheme @param {number} px */
export async function openConflictTab(t, width, scheme, px) {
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
  const { send, evaluate } = tab;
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
    await writeFile(join(DIR, `${name}-${width}${px > 16 ? '-200' : ''}-${scheme}.png`), Buffer.from(data, 'base64'));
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
  await send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 0.8) } });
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
  // Another tab saves a newer version of the page.
  const elsewhere = async () => {
    const page = await draft();
    page.section.blocks[0].heading = 'Saved in another tab';
    const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(page) });
    assert.equal(put.status, 200);
  };
  return { ...tab, port, url: server.url, wait, shot, status, note, focusIn, draft, enter, elsewhere };
}
