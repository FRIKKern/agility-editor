// One tab of a real Chrome on the two pages of two-pages-server.mjs, driven with real key presses and clicks.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { startTestChrome } from '../scripts/lib/chrome.mjs';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from './chrome-env.mjs';
import { keyboard, until } from './dev-editor-tab.mjs';

const EDITOR = `document.querySelector('bp-agility')`;
const BOX = `document.querySelector('[data-slot=agility-text]')`;

/** @param {import('node:test').TestContext} t */
export async function chrome(t) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  return port;
}

/** Runs in the page: every place where words can be shown, offered or kept. */
function everywhere() {
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  /** @type {string[]} */ const html = [], boxes = [];
  const walk = (/** @type {Element | ShadowRoot} */ root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
      if ('value' in el && typeof el.value === 'string') boxes.push(el.value);
    }
  };
  walk(document.documentElement);
  const body = /** @type {HTMLElement} */ (document.documentElement.cloneNode(true));
  for (const el of body.querySelectorAll('script, style')) el.remove();
  html.push(body.outerHTML);
  return { page: html.join('\n'), boxes: boxes.join('\n'),
    content: JSON.stringify([editor?.section, editor?.fields, editor?.values]) };
}

/** @param {number} port @param {any} server @param {string} surface `sdk>` changes page without leaving the document */
export async function visit(port, server, surface) {
  const tab = await openTab(port), { send, evaluate } = tab, { press } = keyboard({ send });
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const ready = () => until(() => evaluate(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
    && ${EDITOR}.section?.blocks.length > 0
    && (document.querySelector('#save')?.disabled ?? false) === false`).catch(() => false), 'the editable page', 20000);
  const load = async (/** @type {string} */ id) => {
    await send('Page.navigate', { url: `${server.url}?page=${id}` });
    await ready();
  };
  const reload = async () => {
    const before = await evaluate('performance.timeOrigin');
    await send('Page.reload');
    await until(() => evaluate(`performance.timeOrigin !== ${before}`).catch(() => false), 'the reload', 20000);
    await ready();
  };
  const status = () => evaluate(`[...document.querySelectorAll('#status, #draft-error, #reset-status')]
    .map((el) => el.textContent.trim()).filter(Boolean).join(' / ')`);
  /** Whether leaving would warn. */
  const warns = () => evaluate(`!dispatchEvent(new Event('beforeunload', { cancelable: true }))`);
  /** Until nothing is on its way and nothing changes any more. */
  const settle = async (quiet = 900) => {
    const end = performance.now() + 40000;
    let last = '', since = performance.now();
    while (performance.now() < end) {
      const now = JSON.stringify([server.saves.length, await status(), await evaluate(`${EDITOR}?.readOnly
        + JSON.stringify(${EDITOR}?.section?.blocks.map((b) => b.text))`)]);
      if (now !== last || server.control.inflight) { last = now; since = performance.now(); }
      else if (performance.now() - since > quiet) return;
      await sleep(50);
    }
    throw new Error(`the page never came to rest: ${last}`);
  };
  /** Opens the paragraph for writing, the caret at its end. */
  const open = async () => {
    await evaluate(`${EDITOR}.focusBlock('p1')`);
    await press('Enter');
    await until(() => evaluate(`!!${BOX}`), 'the text to open');
    await sleep(100);
  };
  /** Presses one key each `gap` ms, without waiting for the page. @param {string} text @param {number} gap */
  const type = async (text, gap) => {
    const start = performance.now(), sent = [];
    for (const [i, c] of [...text].entries()) {
      await sleep(Math.max(0, start + i * gap - performance.now()));
      sent.push(press(c === '\n' ? 'Enter' : c));
    }
    await Promise.all(sent);
    return Math.round((performance.now() - start) / text.length);
  };
  return { ...tab, press, ready, load, reload, status, warns, settle, open, type,
    write: async (/** @type {string} */ text) => { await open(); await type(text, 30); await press('Escape'); },
    /** @param {string} id */
    async go(id) {
      if (surface === 'sdk>') { await evaluate(`go(${JSON.stringify(id)})`); await ready(); return; }
      if (surface === 'own') { await server.restart(id); await reload(); return; }
      await load(id);
    },
    everywhere: () => evaluate(`(${everywhere})()`),
    kept: () => evaluate('JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)])')
      .then(JSON.parse),
    /** Presses Undo or Redo as far as it goes. @param {'Undo' | 'Redo'} side @param {() => Promise<void>} each */
    async all(side, each) {
      const host = `ui-button[aria-label="${side}"]`;
      for (let n = 0; ; n += 1) {
        await until(() => evaluate(`${EDITOR}.readOnly === false`), 'the save after a step', 20000);
        if (n === 20 || await evaluate(`!document.querySelector('${host}')
          || document.querySelector('${host}').hasAttribute('disabled')`)) return n;
        await evaluate(`document.querySelector('${host}').scrollIntoView({ block: 'center' })`);
        await tab.click(`${host} [data-slot=button]`);
        await sleep(60);
        await each();
      }
    },
    /** A half-written field box, left as it is. @param {string} text */
    async halfField(text) {
      await evaluate(`${EDITOR}.select(['p1'])`);
      const at = `document.querySelector('input[aria-label="Field title"]')`;
      if (!await evaluate(`!!${at} && (${at}.focus(), document.activeElement === ${at})`)) return false;
      await type(text, 20);
      return evaluate(`${at}.value.includes(${JSON.stringify(text)})`);
    },
    /** The words of the paragraphs in the editor, and those in an open text box that aren't among them yet. A box for
     * the next paragraph is open inside the one above it, whose words are still there. */
    paragraphs: () => evaluate(`(() => {
      const open = ${BOX}, on = open?.closest('[data-block-id]')?.dataset.blockId;
      const next = open?.getAttribute('aria-label')?.startsWith('New paragraph');
      return ${EDITOR}.section.blocks.filter((b) => b.type === 'paragraph').map((b) =>
        b.id !== on ? b.text : next ? b.text + ' ' + open.value : open.value).join(' '); })()`),
    openBox: () => evaluate(`${BOX}?.value ?? null`) };
}
