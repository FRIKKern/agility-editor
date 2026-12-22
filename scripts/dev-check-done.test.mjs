// Check page's answer in a long article, in headless Chrome at 390, 768 and 1440 px and at 200 % text. An author who
// waits is taken to the result, as before. One who reads or writes meanwhile stays where they are: the note beside the
// canvas says how it went, once, and Check page in the header leads to the result, in its place and with its size.
// With AGILITY_EVIDENCE_DIR set it saves check-done-<what>-….png there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { keyboard } from '../test-support/dev-editor-tab.mjs';
import { longArticle } from '../test-support/long-article.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { prove } from './dev.mjs';
import { findChrome } from './lib/chrome.mjs';
import { CHECK, EDITOR, PAINT } from './lib/keyboard-journey.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
const WORD = "document.getElementById('proof-state').textContent";
/** Each change of the result's words and of the note's, with whether a screen reader would say it. */
const RECORDER = `window.said = []; new MutationObserver((changes) => {
  const region = document.getElementById('proof-status'), note = ${query('[data-slot=agility-key-note]')};
  const now = region.innerText.trim();
  if (now !== window.last) said.push(['result', now, region.getAttribute('aria-live') !== 'off']);
  window.last = now;
  if (note && note.textContent !== (window.lastNote ?? '')) said.push(['note', note.textContent, true]);
  window.lastNote = note?.textContent;
}).observe(document.body, { subtree: true, childList: true, characterData: true })`;
const STATE = `(() => { const at = document.activeElement, button = ${query(CHECK)};
  const box = (node) => { const r = node.getBoundingClientRect();
    return [r.left + scrollX, r.top + scrollY, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  const note = ${query('[data-slot=agility-key-note]')}, result = document.getElementById('proof-status');
  return { y: Math.round(scrollY), focus: at.id || at.dataset.slot || at.dataset.blockId || at.localName,
    label: button.textContent, check: box(button), more: box(${query('.top [data-slot=popover-trigger]')}),
    whole: button.scrollWidth <= button.clientWidth, note: note?.textContent ?? '',
    live: result.getAttribute('aria-live'), result: Math.round(result.getBoundingClientRect().top) }; })()`;

/** A long article in a tab, and what the tests do to it.
 * @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} theme
 * @param {number} text @param {Function} [proof] */
async function article(t, width, theme, text, proof) {
  const { blocks, layout: { frames } } = longArticle(6);
  const list = /** @type {any} */ (blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
    compact: frames.compact.places[block.id].area })));
  const look = await lookTab(t, list, undefined, { prove: proof });
  const { evaluate, send } = look, { press } = keyboard(look), height = width === 390 ? 844 : 900;
  await look.view(width, theme, height);
  await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
  const still = async () => { for (let i = 0; i < 4; i++) await evaluate(PAINT); };
  /** Presses Check page from the keyboard. */
  const check = async () => {
    await evaluate(`${query(CHECK)}.focus()`);
    await still();
    const before = await evaluate(STATE);
    await press('Enter');
    await until(() => evaluate(WORD), (state) => state === 'Checking');
    return before;
  };
  return {
    look, evaluate, send, press, height, still, check,
    /** Opens the page and presses Check page. The answer waits for `answered`; without a proof it is refused. */
    async start() {
      await look.open('/', `${EDITOR}?.readOnly === false`, theme);
      await evaluate(`{ const real = fetch, go = new Promise((done) => { window.__answer = done; });
        window.fetch = async (path, init) => { if (!String(path).includes('/api/proof')) return real(path, init);
          const answer = ${proof ? 'await real(path, init)' : `new Response('{"error":"No."}', { status: 500 })`};
          await go; return answer; }; }`);
      await evaluate(RECORDER);
      return check();
    },
    async answered() {
      await evaluate('window.__answer()');
      await until(() => evaluate(WORD), (state) => state && !/^(Checking|Not checked)/.test(state));
      await still();
      return evaluate(STATE);
    },
    async wheel(/** @type {number} */ deltaY) {
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: height / 2, deltaX: 0, deltaY });
      await still();
    },
    async shot(/** @type {string} */ name) {
      if (!DIR) return;
      await mkdir(DIR, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(DIR, `check-done-${name}-${width}-${text}-${theme}.png`), Buffer.from(data, 'base64'));
    },
  };
}

for (const width of [390, 768, 1440]) for (const text of [16, 32]) {
  test(`at ${width} ${text} px Show result has Check page's place and size, and is gone once the result is seen`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, start, answered, wheel, still, shot } = await article(t, width, 'light', text);
    const before = await start();
    await wheel(40);
    const after = await answered();
    console.log(`SIZE ${width} ${text} ${JSON.stringify([before, after])}`);
    equal(before.label, 'Check page');
    equal(after.label, 'Show result');
    deepEqual([after.check, after.more], [before.check, before.more], 'nothing in the header moves');
    ok(after.whole, 'its words fit');
    equal(after.note, 'Check page couldn’t finish. The result is at the bottom of the page.');
    await shot('header');
    if (width === 1440 && text === 16) {
      await wheel(10);
      equal((await evaluate(STATE)).note, after.note, 'the note stays long enough to read');
      await setTimeout(10100);
      await wheel(10);
      const later = await evaluate(STATE);
      deepEqual([later.note, later.label], ['', 'Show result'], 'then it goes with the next act, and the way stays');
    }
    // The author goes there with no button.
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Check page' && !note);
    await still();
    deepEqual((await evaluate(STATE)).check, before.check);
  });
}

for (const [width, theme, text] of /** @type {const} */ ([[1440, 'light', 16], [390, 'dark', 16],
  [390, 'light', 32]])) {
  test(`at ${width} ${theme} ${text} px Check page takes only an author who waited to its result`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const page = await article(t, width, theme, text, prove);
    const { evaluate, press, height, still, check, start, answered, wheel, shot } = page;
    /** What was said since "Checking": the note, once, and nothing from the result's own region. */
    const heard = async (/** @type {string} */ note) => {
      const said = (await evaluate('window.said')).filter(([, words, live]) => live && words);
      const from = said.findLastIndex(([who, words]) => who === 'result' && words.startsWith('Checking'));
      deepEqual(said.slice(from + 1), [['note', note, true]]);
    };

    await start();
    const waited = await answered();
    console.log(`DONE ${width} ${text} waited ${JSON.stringify(waited)}`);
    deepEqual([waited.focus, waited.label, waited.note], ['proof-status', 'Check page', '']);
    ok(waited.result >= 0 && waited.result < height, 'the result is in view');

    // Reading: the wheel, and nothing else. Focus is still on Check page.
    await start();
    await wheel(1500);
    const reading = await evaluate(STATE), read = await answered();
    console.log(`DONE ${width} ${text} reading ${JSON.stringify([reading, read])}`);
    deepEqual([read.y, read.focus], [reading.y, reading.focus], 'the page stays where the author reads');
    equal(read.label, 'Show result');
    match(read.note, /^Check page is done: .+[^.]\. The result is at the bottom of the page\.$/);
    await heard(read.note);
    await shot('reading');
    await evaluate(`scrollTo({ top: 0, behavior: 'instant' }); ${query(CHECK)}.focus()`);
    await still();
    await shot('top');
    await press('Enter');
    await still();
    const went = await evaluate(STATE);
    deepEqual([went.focus, went.label, went.note], ['proof-status', 'Check page', ''], 'it leads to the result');
    ok(went.result >= 0 && went.result < height);
    match(await evaluate(WORD), /^(Clean|Blocked|\d)/, 'and starts no new check');
    await check(); // The next press does.

    // Writing: a paragraph's words are open, and letters go in.
    await start();
    await evaluate(`${EDITOR}.focusBlock('p5-3')`);
    await press('Enter');
    await until(() => evaluate("!!document.activeElement.closest('[data-slot=agility-text]')"), Boolean);
    for (const letter of 'more') await press(letter);
    await still();
    const writing = await evaluate(STATE), wrote = await answered();
    console.log(`DONE ${width} ${text} writing ${JSON.stringify([writing, wrote])}`);
    deepEqual([wrote.y, wrote.focus, wrote.label], [writing.y, writing.focus, 'Show result'], 'page and caret stay');
    ok(wrote.note.startsWith('Check page is done: '));
    await shot('writing');
    await press('x');
    ok(await evaluate("(document.activeElement.value ?? document.activeElement.textContent).includes('morex')"),
      'the letters go on');
    // An edit is a new page: the old result is gone, and so is the way to it.
    await press('Escape');
    await until(() => evaluate(WORD), (state) => /^Not/.test(state));
    await still();
    const edited = await evaluate(STATE);
    deepEqual([edited.label, edited.live], ['Check page', null]);
    ok(!edited.note.includes('Check page is done'));
  });
}
