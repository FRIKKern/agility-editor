// Drives + Block and then the keyboard as an author does who starts typing at once: no wait between the press on a
// block and the first letter, nor between letters. A save can be made slow, so all of it happens while it runs.
import { setTimeout as pause } from 'node:timers/promises';
import { EDITOR, keyboard, openEditor, until } from './dev-editor-tab.mjs';

const TRIGGER = '[data-slot=agility-block-popover] ui-popover-trigger:defined button';
const CONTENT = '[data-slot=agility-block-popover] ui-popover-content:defined';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
const SLOW = `(() => {
  const send = window.fetch;
  window.fetch = async (url, init) => {
    if (init?.method === 'PUT' && window.slow) await new Promise((done) => setTimeout(done, window.slow));
    if (init?.method === 'PUT' && window.fail) return Response.json({ error: 'No.' }, { status: 500 });
    return send(url, init);
  };
})()`;

/** @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} scheme */
export async function openTyping(t, width, scheme) {
  const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
  const { evaluate, send, draft, ready } = tab;
  const { press } = keyboard(tab);
  await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1,
    mobile: false });
  const blocks = () => evaluate(`${EDITOR}.section.blocks`);
  // Idle for longer than the page takes to start the save that a finished one lets through.
  const idle = async () => {
    for (let quiet = 0; quiet < 4;) {
      quiet = await evaluate(`${EDITOR}.readOnly === false`) ? quiet + 1 : 0;
      await pause(25);
    }
  };
  const reload = async () => {
    await send('Page.reload');
    await pause(100);
    await ready();
    await evaluate(SLOW);
  };
  const trusted = (/** @type {string} */ type) => evaluate(`(() => {
    const event = new Event(${JSON.stringify(type)}, { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);

  return {
    ...tab, press, blocks, idle, reload, pause,
    /** The start page again, in a fresh load. */
    async start() {
      await tab.evaluate(`fetch('/api/reset', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: '{}' }).then((res) => res.json())`);
      await evaluate('sessionStorage.clear()');
      await reload();
      return { before: await blocks() };
    },
    slow: (/** @type {number} */ ms) => evaluate(`window.slow = ${ms}; true`),
    fail: () => evaluate('window.fail = true'),
    /** What is typed in the open box. */
    box: () => evaluate(`(({ value, textContent }) => value ?? textContent)(document.activeElement)`),
    /** Holds back every answer to the page for `ms`, as a slow server does. @param {number} ms */
    async late(ms) {
      await send('Network.enable');
      await send('Network.emulateNetworkConditions', { offline: false, latency: ms, downloadThroughput: -1,
        uploadThroughput: -1 });
      return evaluate(`(async () => { const start = performance.now(); await (await fetch('/api/draft')).text();
        return Math.round(performance.now() - start); })()`);
    },
    /** Types a key each `gap` ms, whatever the page is doing. @param {string} words @param {number} gap */
    async race(words, gap) {
      const start = performance.now(), sent = [];
      for (const [i, key] of [...words].entries()) {
        await pause(Math.max(0, start + i * gap - performance.now()));
        sent.push(press(key === '\n' ? 'Enter' : key));
      }
      await Promise.all(sent);
    },
    /** Opens + Block by keys and presses Enter on a block. Returns at once. @param {string} id */
    async add(id) {
      const button = `${CONTENT} [data-template-id=${id}] [data-slot=button]`;
      await evaluate(`${q(TRIGGER)}.focus()`);
      await press('Enter');
      await until(() => evaluate(`${q(`${CONTENT} input[type=search]`)} === document.activeElement`), 'the palette');
      await evaluate(`${q(button)}.focus({ preventScroll: true })`);
      await press('Enter');
    },
    /** Types as fast as keys can be sent; a line break is Enter. @param {string} words */
    async type(words) { for (const key of words) await press(key === '\n' ? 'Enter' : key); },
    focus: (/** @type {string} */ id) => evaluate(`${EDITOR}.focusBlock(${JSON.stringify(id)})`),
    note: () => evaluate(`${q('[data-slot=agility-key-note]')}?.textContent ?? ''`),
    status: () => evaluate(`${q(`${CONTENT} [role=status]`)}?.textContent ?? ''`),
    lifted: () => evaluate(`!!${EDITOR}.querySelector('[aria-grabbed=true]')`),
    canvas: () => evaluate(`${q('bp-agility [data-slot=agility-canvas]')}.innerText`),
    asks: () => trusted('beforeunload'),
    /** Waits until nothing is on its way, then reads the new blocks from the server, which follow the old ones or the
     * one that was selected. @param {number} before @param {number} added @param {number} [ms] */
    async settled(before, added, ms = 10000) {
      const old = new Set(['h1', 'p1', 'img', 'a1']);
      /** @type {any[]} */ let found = [];
      const deadline = performance.now() + ms;
      let last = '', changed = performance.now();
      do {
        await idle();
        found = (await draft()).section.blocks.filter(({ id }) => !old.has(id));
        const now = JSON.stringify(found);
        if (found.length === added && now === last) break;
        if (now !== last) changed = performance.now();
        last = now;
        await pause(60);
      } while (performance.now() < deadline && performance.now() - changed < 6000);
      return found;
    },
    async undo() {
      await idle();
      const undone = await evaluate(`${EDITOR}.undo()`);
      await idle();
      return undone;
    },
  };
}
