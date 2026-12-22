// Check page's answer in a long article, in headless Chrome at 1440 and 390 px. An author who waits is taken to the
// result, as before. One who reads or writes meanwhile stays where they are: the result is said, focus and page stand
// still, and a button leads to it. With AGILITY_EVIDENCE_DIR set it saves check-answer-<what>-….png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK, EDITOR, PAINT } from './lib/keyboard-journey.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const READY = '[data-slot=agility-check-ready]';
const BLOCK = '[data-block-id="p5-3"]';
/** Each change of the result's words, with whether the region was live then. */
const RECORDER = `window.said = []; new MutationObserver(() => {
  const region = document.getElementById('proof-status');
  said.push([document.getElementById('proof-state').textContent, region.getAttribute('aria-live') !== 'off']);
}).observe(document.getElementById('proof-status'), { subtree: true, childList: true, characterData: true })`;
const STATE = `(() => { const ready = ${query(READY)}, at = document.activeElement;
  const box = ready?.checkVisibility() && ready.querySelector('[data-slot=button]').getBoundingClientRect();
  return { y: Math.round(scrollY), focus: at.id || at.dataset.slot || at.dataset.blockId || at.localName,
    ready: box ? [box.left, box.top, box.right, box.bottom].map(Math.round) : null,
    result: Math.round(document.getElementById('proof-status').getBoundingClientRect().top) }; })()`;

for (const [width, height, theme, text] of /** @type {const} */ ([[1440, 900, 'light', 16], [390, 844, 'dark', 16],
  [390, 844, 'light', 32]])) {
  test(`at ${width} ${theme} ${text} px Check page takes only an author who waited to its result`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { blocks, layout: { frames } } = longArticle(6);
    const list = /** @type {any} */ (blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
      compact: frames.compact.places[block.id].area })));
    const look = await lookTab(t, list, undefined, { prove });
    const { evaluate, send } = look, { press } = keyboard(look);
    await look.view(width, theme, height);
    await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
    const still = async () => { for (let i = 0; i < 4; i++) await evaluate(PAINT); };
    const shot = async (/** @type {string} */ name) => {
      if (!DIR) return;
      await mkdir(DIR, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `check-answer-${name}-${width}-${text}-${theme}.png`), Buffer.from(data, 'base64'));
    };
    /** Opens the page and presses Check page. With `held`, the answer waits until `answered` asks for it. */
    const check = async (held = false) => {
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      if (held) await evaluate(`{ const real = fetch, go = new Promise((done) => { window.__answer = done; });
        window.fetch = async (path, init) => { const answer = await real(path, init);
          if (String(path).includes('/api/proof')) await go;
          return answer; }; }`);
      await evaluate(RECORDER);
      await evaluate(`${query(CHECK)}.focus()`);
      await press('Enter');
      await until(() => evaluate("document.getElementById('proof-state').textContent"),
        (state) => state === 'Checking');
    };
    const answered = async () => {
      await evaluate('window.__answer?.()');
      await until(() => evaluate("document.getElementById('proof-state').textContent"),
        (state) => state && !/^(Checking|Not checked)/.test(state));
      await still();
      return evaluate(STATE);
    };
    /** The result was said by its region, which was live. */
    const heard = async () => {
      const last = (await evaluate('window.said')).at(-1);
      ok(!/^(Checking|Not checked)/.test(last[0]) && last[1], `heard: ${JSON.stringify(last)}`);
    };

    await check();
    const waited = await answered();
    console.log(`ANSWER ${width} ${text} waited ${JSON.stringify(waited)}`);
    deepEqual([waited.focus, waited.ready], ['proof-status', null]);
    ok(waited.result >= 0 && waited.result < height, 'the result is in view');

    // Reading: the wheel, and nothing else. Focus is still on Check page.
    await check(true);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: height / 2, deltaX: 0,
      deltaY: 1500 });
    await still();
    const reading = await evaluate(STATE), read = await answered();
    console.log(`ANSWER ${width} ${text} reading ${JSON.stringify([reading, read])}`);
    equal(read.y, reading.y, 'the page stays where the author reads');
    ok(read.ready, 'a button says the result is there');
    ok(read.ready[0] >= 0 && read.ready[2] <= width && read.ready[1] >= 0 && read.ready[3] <= height / 4, 'whole');
    await heard();
    await shot('reading');
    const [left, top, right, bottom] = read.ready;
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', { type, x: (left + right) / 2, y: (top + bottom) / 2, button: 'left',
        clickCount: 1 });
    }
    await still();
    const went = await evaluate(STATE);
    deepEqual([went.focus, went.ready], ['proof-status', null], 'it leads to the result, and is gone');
    ok(went.result >= 0 && went.result < height);

    // Writing: a paragraph's words are open, and letters go in.
    await check(true);
    await evaluate(`${EDITOR}.focusBlock('p5-3')`);
    await press('Enter');
    await until(() => evaluate("!!document.activeElement.closest('[data-slot=agility-text]')"), Boolean);
    for (const letter of 'more') await press(letter);
    await still();
    const writing = await evaluate(STATE), wrote = await answered();
    console.log(`ANSWER ${width} ${text} writing ${JSON.stringify([writing, wrote])}`);
    deepEqual([wrote.y, wrote.focus], [writing.y, writing.focus], 'page and caret stay');
    ok(wrote.ready);
    await heard();
    await shot('writing');
    await press('x');
    ok(await evaluate("document.activeElement.value?.includes('morex') ?? true"), 'the letters go on');
    // An edit is a new page: the old result is gone, and so is the way to it.
    await press('Escape');
    await until(() => evaluate("document.getElementById('proof-state').textContent"), (state) => /^Not/.test(state));
    await still();
    equal((await evaluate(STATE)).ready, null);
    ok(await evaluate(`!!${query(BLOCK)}`));
  });
}
