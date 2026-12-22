// A writer whose server answers late, for scripts/dev-slow-save*.test.mjs: on Agility's own page, or in an app that
// mounts the editor. Keys go to Chrome at a steady pace and never wait for the page.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, keyboard, openEditor } from './dev-editor-tab.mjs';
import { openPaper } from './slow-paper.mjs';

export const CTRL = 2, REDO = 10, START = 'The lamp stands here.', NEXT = 'The last one.';
const PAGE = `[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id] p')]
  .filter((p) => !p.querySelector('p')).map((p) =>
  p.querySelector('textarea')?.value ?? p.textContent).filter(Boolean)`;

/** The page with two paragraphs, p1 and p2. @param {any} section */
function twoParagraphs(section) {
  section.blocks = section.blocks.filter((/** @type {any} */ block) => ['h1', 'p1'].includes(block.id));
  Object.assign(section.blocks[1], { text: START });
  section.blocks.push({ id: 'p2', type: 'paragraph', text: NEXT });
  for (const frame of /** @type {any[]} */ (Object.values(section.layout.frames))) if (frame.places) {
    for (const id of Object.keys(frame.places)) if (!['h1', 'p1'].includes(id)) delete frame.places[id];
    const [, left, end, right] = frame.places.p1.area;
    frame.places.p2 = { ...frame.places.p1, area: [end, left, end + 1, right] };
  }
}

/** Agility's own page. @param {import('node:test').TestContext} t */
async function openOwn(t) {
  const tab = await openEditor(t, 1440, 'light', twoParagraphs), { evaluate } = tab;
  return {
    ...tab, path: '/api/draft',
    saving: () => evaluate(`${EDITOR}.readOnly`),
    resting: () => evaluate(`!${EDITOR}.readOnly`),
    /** Each save from now on fails after a while: a status, 'lost' for a connection that breaks, or '' for none. */
    refuse: (/** @type {string} */ how) => evaluate(`(() => { window.how = '${how}';
      if (window.sent) return;
      const send = window.sent = window.fetch;
      window.fetch = async (path, init) => {
        const how = window.how;
        if (init?.method !== 'PUT' || !how) return send(path, init);
        await new Promise((done) => setTimeout(done, 600));
        if (how === 'lost') throw new TypeError('Failed to fetch');
        return new Response('{"error":"No room"}', { status: Number(how) });
      }; })()`),
    said: () => evaluate(`({ '': 'failed', conflict: 'conflict' })[${EDITOR}.getAttribute('draft-unsaved')] ?? ''`),
  };
}

/** @param {import('node:test').TestContext} t @param {boolean} [mounted] in an app, not on Agility's own page */
export async function slowWriter(t, mounted = false) {
  const tab = await (mounted ? openPaper(t, twoParagraphs) : openOwn(t));
  const { evaluate, send, draft, saving, resting } = tab, { press } = keyboard(tab);
  /** Holds back every answer to the page for `ms`, saves too. */
  const slow = async (/** @type {number} */ ms) => {
    await send('Network.enable');
    await send('Network.emulateNetworkConditions', { offline: false, latency: ms, downloadThroughput: -1,
      uploadThroughput: -1 });
    if (ms) assert.ok(await evaluate(`(async () => { const start = performance.now();
      await (await fetch('${tab.path}')).text(); return performance.now() - start; })()`) >= ms, 'it answers late');
  };
  /** Until nothing is being saved, for a while. */
  const rest = async (quiet = 400) => {
    for (let since = performance.now(), end = since + 60000; performance.now() - since < quiet; await sleep(30)) {
      if (!await resting()) since = performance.now();
      assert.ok(performance.now() < end, 'the page never came to rest');
    }
  };
  /** A double-click by hand, `between` ms from press to press. */
  const open = async (/** @type {string} */ id, between = 120) => {
    const place = await evaluate(`(() => { const p = document.querySelector('[data-block-id=${id}] p');
      const range = document.createRange(); range.selectNodeContents(p); const r = range.getClientRects()[0];
      return { x: r.left + 5, y: r.top + r.height / 2 }; })()`);
    const look = async (/** @type {string} */ when) => console.log('# at', id, when, JSON.stringify(place), await evaluate(
      `(() => { const at = document.elementFromPoint(${place.x}, ${place.y}), p = document.querySelector('[data-block-id=${id}] p');
        const a = document.activeElement;
        return JSON.stringify({ under: at?.closest('[data-block-id]')?.dataset.blockId, tag: at?.localName, p: p?.getBoundingClientRect(),
          scroll: scrollY, active: a.localName + ':' + a.closest('[data-block-id]')?.dataset.blockId + ':' + a.value,
          status: document.querySelector('#status')?.textContent, blocks: [...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')]
          .map((b) => [b.dataset.blockId, Math.round(b.getBoundingClientRect().top), b.textContent.slice(0, 12)].join(' ')) }); })()`));
    await look('before');
    for (const clickCount of [1, 2]) {
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...place, button: 'left', clickCount });
      await look('press ' + clickCount);
      await sleep(between);
      await look('after ' + clickCount);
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
    const goesOn = document.activeElement.dispatchEvent(new ClipboardEvent('paste',
      { clipboardData: data, bubbles: true, cancelable: true }));
    if (goesOn) document.execCommand('insertText', false, ${JSON.stringify(plain)}); })()`);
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
  /** Opens p1 at its end, and a new paragraph under it. */
  const begin = async () => {
    await open('p1');
    await sleep(300); // For 200 ms the editor's library may move the caret back.
    await press('End');
    await sleep(80);
  };
  /** Looks at every frame whether the caret is in sight after the last letter of an open text. Returns what was not so
   * since `watchCaret`, and how many frames were looked at. */
  const watchCaret = () => evaluate(`(() => { window.stray = []; window.frames_ = 0;
    const look = () => {
      const at = document.activeElement, r = at.getBoundingClientRect(); window.frames_++;
      if (!at.matches('[data-slot=agility-text]') || at.selectionStart !== at.value.length
        || at.selectionEnd !== at.value.length || r.bottom <= 0 || r.top >= innerHeight)
        window.stray.push([at.localName, at.value, at.selectionStart, Math.round(r.top)].join(' '));
      window.looking = requestAnimationFrame(look);
    };
    look(); })()`);
  const strays = () => /** @type {Promise<[string[], number]>} */ (evaluate(`cancelAnimationFrame(window.looking),
    [window.stray, window.frames_]`));
  /** The words of the block that has the focus. */
  const place = () => evaluate(`document.activeElement.closest('[data-block-id]')?.querySelector('p')?.textContent`);
  /** Whether the browser would ask before the page is left. */
  const warns = () => evaluate(`!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))`);
  return { ...tab, press, slow, rest, open, race, paste, page, saved, three, begin, saving, warns,
    watchCaret, strays, place };
}
