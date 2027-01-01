// Opens the dev page in an owned headless Chrome and drives it by keyboard. Everything it starts (the dev server,
// Chrome, the tab) is stopped in the test's teardown, also when the test fails or times out.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { startDevServer } from '../scripts/dev.mjs';
import { startTestChrome } from '../scripts/lib/chrome.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from './chrome-env.mjs';

export const EDITOR = 'document.querySelector("bp-agility")';
/** CDP modifier bits. */
export const ALT = 1, SHIFT = 8;
const CODES = {
  Tab: 9, Enter: 13, Escape: 27, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  F2: 113, '.': 190,
};

/** @param {() => Promise<unknown>} read @param {string} what @param {number} [ms] */
export async function until(read, what, ms = 8000) {
  const deadline = performance.now() + ms;
  do {
    if (await read()) return;
    await setTimeout(50);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${what}`);
}

/**
 * @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme
 * @param {(section: any) => void} [edit] changes the start page's section before the page loads
 * @param {string} [captures] a folder for screenshots, none when unset
 * @param {Parameters<typeof startDevServer>[2]} [read] how the page's files are read, such as filesApart
 */
export async function openEditor(t, width, scheme, edit, captures, read) {
  const server = await startDevServer(0, undefined, read);
  /** @type {Awaited<ReturnType<typeof openTab>> | undefined} */ let tab;
  t.after(async () => {
    try { if (tab) await Promise.race([tab.close(), setTimeout(2000, undefined, { ref: false })]); }
    finally { await server.close(); }
  });
  const draftUrl = new URL('/api/draft', server.url);
  const draft = () => fetch(draftUrl, { signal: AbortSignal.timeout(4000) }).then((res) => res.json());
  if (edit) {
    const start = await draft();
    edit(start.section);
    const body = JSON.stringify(start), signal = AbortSignal.timeout(4000);
    assert.equal((await fetch(draftUrl, { method: 'PUT', body, signal })).status, 200);
  }
  const port = await freePort();
  assert.ok(port > 18000 && port !== 8792 && port !== 8793);
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  tab = await openTab(port, { timeoutMs: 4000 });
  const { send, evaluate } = tab;
  await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
  assert.equal((await send('Page.navigate', { url: server.url })).errorText, undefined);
  const ready = () => until(() => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`)
    .catch(() => false), 'the editable page');
  await ready();
  /** @param {string} name */
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await evaluate(`(async () => {
      await document.fonts.ready;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    })()`);
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(captures, `${name}-${width}-${scheme}.png`), Buffer.from(data, 'base64'));
  };
  /** The focused element's accessible role, name and description. */
  const ax = async () => {
    const { result: { objectId } } = await send('Runtime.evaluate', { expression: 'document.activeElement' });
    const [node] = (await send('Accessibility.getPartialAXTree', { objectId, fetchRelatives: false })).nodes;
    return { role: node.role?.value, name: node.name?.value, description: node.description?.value };
  };
  return { ...tab, ready, draft, shot, ax, port };
}

/** Presses keys through CDP and counts them. @param {{ send: (method: string, params: object) => Promise<any> }} tab */
export function keyboard({ send }) {
  const counts = { tabs: 0, total: 0 };
  /** @param {string} key @param {number} [modifiers] */
  const press = async (key, modifiers = 0) => {
    counts.total++;
    if (key === 'Tab') counts.tabs++;
    const letter = /^[a-z]$/i.test(key);
    const code = letter ? `Key${key.toUpperCase()}` : key === '.' ? 'Period' : key;
    const windowsVirtualKeyCode = letter ? key.toUpperCase().charCodeAt(0) : CODES[key];
    const text = modifiers & ~SHIFT ? undefined : key.length === 1 ? key : key === 'Enter' ? '\r' : undefined;
    const event = { key, code, windowsVirtualKeyCode, modifiers };
    const commands = key === 'a' && (modifiers === 4 || modifiers === 2) ? ['SelectAll'] : undefined;
    await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, text, commands });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  };
  return { counts, press };
}
