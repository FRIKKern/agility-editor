// A writer on the dev page whose server answers late, for scripts/dev-slow-save.test.mjs. Keys go to Chrome at a steady
// pace and never wait for the page. Works with the shared editor and with the plain text box.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, openEditor, until } from './dev-editor-tab.mjs';
import { paperEditorFile } from './paper-editor.mjs';

export const CTRL = 2, START = 'The lamp stands here.', NEXT = 'The last one.';
const PAGE = `[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id] p')]
  .filter((p) => !p.querySelector('p')).map((p) =>
  p.querySelector('textarea')?.value ?? p.textContent).filter(Boolean)`;

/** The page with two paragraphs, p1 and p2. @param {import('node:test').TestContext} t */
export async function slowWriter(t) {
  process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
  const tab = await openEditor(t, 1440, 'light', (section) => {
    section.blocks = section.blocks.filter((block) => ['h1', 'p1'].includes(block.id));
    Object.assign(section.blocks[1], { text: START });
    section.blocks.push({ id: 'p2', type: 'paragraph', text: NEXT });
    for (const frame of Object.values(section.layout.frames)) if (frame.places) {
      for (const id of Object.keys(frame.places)) if (!['h1', 'p1'].includes(id)) delete frame.places[id];
      const [, left, end, right] = frame.places.p1.area;
      frame.places.p2 = { ...frame.places.p1, area: [end, left, end + 1, right] };
    }
  });
  const { evaluate, send, draft } = tab, { press } = keyboard(tab);
  const loaded = () => until(() => evaluate(`!document.querySelector('meta[name=agility-paper-editor]')
    || !!customElements.get('bp-paper-canvas')`), 'the text editor');
  /** Holds back every answer to the page for `ms`, saves too. */
  const slow = async (/** @type {number} */ ms) => {
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: false, latency: ms, downloadThroughput: -1,
      uploadThroughput: -1 });
    if (ms) assert.ok(await evaluate(`(async () => { const start = performance.now();
      await (await fetch('/api/draft')).text(); return performance.now() - start; })()`) >= ms, 'it answers late');
  };
  const saving = () => evaluate(`${EDITOR}.readOnly`);
  /** Until nothing is being saved, for a while. */
  const rest = async (quiet = 400) => {
    for (let since = performance.now(), end = since + 60000; performance.now() - since < quiet; await sleep(30)) {
      if (await saving()) since = performance.now();
      assert.ok(performance.now() < end, 'the page never came to rest');
    }
  };
  /** A double-click by hand, `between` ms from press to press. */
  const open = async (/** @type {string} */ id, between = 120) => {
    const place = await evaluate(`(() => { const p = document.querySelector('[data-block-id=${id}] p');
      const range = document.createRange(); range.selectNodeContents(p); const r = range.getClientRects()[0];
      return { x: r.left + 5, y: r.top + r.height / 2 }; })()`);
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...place, button: 'left', clickCount });
      await sleep(between);
    }
  };
  /** Types at one key each `gap` ms, whatever the page does. A line end is Enter. */
  const race = async (/** @type {string} */ words, /** @type {number} */ gap) => {
    const start = performance.now(), sent = [];
    for (const [i, c] of [...words].entries()) {
      await sleep(Math.max(0, start + i * gap - performance.now()));
      sent.push(press(c === '\n' ? 'Enter' : c));
    }
    await Promise.all(sent);
  };
  const paste = (/** @type {string} */ plain) => evaluate(`(() => { const data = new DataTransfer();
    data.setData('text/plain', ${JSON.stringify(plain)});
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true })); })()`);
  const page = () => /** @type {Promise<string[]>} */ (evaluate(PAGE));
  const saved = async () => (await draft()).section.blocks.slice(1).map((/** @type {any} */ block) => block.text);
  /** The page, what is stored, and the page after a reload. */
  const three = async () => {
    await slow(0);
    await rest();
    const all = [await page(), await saved()];
    await send('Page.reload');
    await sleep(200);
    await tab.ready();
    return [...all, await page()];
  };
  await loaded();
  /** Opens p1 at its end, and a new paragraph under it. */
  const begin = async () => {
    await open('p1');
    await sleep(300); // For 200 ms the editor's library may move the caret back.
    await press('End');
    await sleep(80);
  };
  return { ...tab, press, slow, rest, open, race, paste, page, saved, three, begin, saving };
}
