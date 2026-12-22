// Check page's answer in a long article, in headless Chrome at 390, 768 and 1440 px and at 200 % text. An author who
// waits is taken to the result, as before. One who reads or writes meanwhile stays where they are: the bar says how it
// went, once, also over an open text's hint and what the check found, and Check page in the header leads to the
// result, in its place and with its size. With AGILITY_EVIDENCE_DIR set it saves check-done-<what>-….png there.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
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
const BLOCK = '[data-block-id="p5-3"]';
const WORD = "document.getElementById('proof-state').textContent";
/** What a screen reader is given: the result's words, and whether its region was live, and what the bar reads out. */
const RECORDER = `window.said = []; new MutationObserver((changes) => {
  const region = document.getElementById('proof-status'), now = region.innerText.trim();
  if (now !== window.last) said.push(['result', now, region.getAttribute('aria-live') !== 'off']);
  window.last = now;
  for (const { target, addedNodes } of changes) if (target.dataset?.slot === 'agility-said-aloud') {
    for (const node of addedNodes) said.push(['bar', node.textContent, true]);
  }
}).observe(document.body, { subtree: true, childList: true, characterData: true })`;
const STATE = `(() => { const at = document.activeElement, button = ${query(CHECK)};
  const box = (node) => { const r = node.getBoundingClientRect();
    return [r.left + scrollX, r.top + scrollY, r.width, r.height].map((n) => Math.round(n * 10) / 10); };
  // The words the bar draws in a part of it, else ''.
  const drawn = (slot) => { const node = document.querySelector('[data-slot=agility-said] [data-slot=' + slot + ']');
    return node?.getBoundingClientRect().width > 9 && node.textContent ? node.dataset.said ?? node.textContent : ''; };
  const bar = ${query('[data-slot=agility-said-line]')}.getBoundingClientRect();
  const result = document.getElementById('proof-status');
  return { y: Math.round(scrollY), focus: at.id || at.dataset.slot || at.dataset.blockId || at.localName,
    label: button.textContent, check: box(button), more: box(${query('#more button')}),
    whole: button.scrollWidth <= button.clientWidth, drawn: drawn('agility-check-done'),
    note: ${query('[data-slot=agility-check-done]')}?.textContent ?? '', hint: drawn('agility-key-note'),
    inWindow: bar.top >= 0 && bar.bottom <= innerHeight, found: drawn('agility-found'),
    words: Math.round(${query(BLOCK)}.getBoundingClientRect().top),
    live: result.getAttribute('aria-live'), result: Math.round(result.getBoundingClientRect().top) }; })()`;

/** A long article in a tab, and what the tests do to it.
 * @param {import('node:test').TestContext} t @param {number} width @param {'light' | 'dark'} theme
 * @param {number} text @param {Function} [proof] */
async function article(t, width, theme, text, proof) {
  const { blocks, layout: { frames } } = longArticle(6);
  const list = /** @type {any} */ (blocks.map((block) => ({ ...block, wide: frames.wide.places[block.id].area,
    compact: frames.compact.places[block.id].area })));
  const look = await lookTab(t, list, undefined, { prove: proof, mouse: true });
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
    ok(after.drawn.startsWith('Check page couldn’t finish.'), `in the bar: ${after.drawn}`);
    await shot('header');
    // The author goes there with no button.
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, note }) => label === 'Check page' && !note);
    await still();
    deepEqual((await evaluate(STATE)).check, before.check);
  });
}

for (const [width, theme, text] of /** @type {const} */ ([[1440, 'light', 16], [768, 'light', 16], [390, 'dark', 16],
  [390, 'light', 32]])) {
  test(`at ${width} ${theme} ${text} px Check page takes only an author who waited to its result`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const page = await article(t, width, theme, text, prove);
    const { evaluate, press, height, still, check, start, answered, wheel, shot } = page;
    /** What was read out since "Checking": the bar's words, once, and nothing from the result's own region. */
    const heard = async (/** @type {string} */ note) => {
      const since = async () => {
        const said = (await evaluate('window.said')).filter(([, words, live]) => live && words);
        return said.slice(said.findLastIndex(([who, words]) => who === 'result' && words.startsWith('Checking')) + 1);
      };
      deepEqual(await until(since, (said) => said?.length > 0), [['bar', note, true]]);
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
    equal(read.focus, reading.focus);
    ok(Math.abs(read.words - reading.words) <= 1, 'the words stay where the author reads them');
    ok(/^Check(ed\.| page is done:)/.test(read.drawn) && read.inWindow, `the bar says it: ${read.drawn}`);
    equal(read.label, 'Show result');
    match(read.note, /^Check page is done: .+[^.]\. The result is at the bottom of the page\.$/);
    await heard(read.note);
    await shot('reading');
    if (width < 1000) {
      // Here the bar also has what the check found. It may come after, and doesn't cover the answer.
      const line = query('[data-slot=agility-said-line] [data-slot=agility-found]');
      await evaluate(`${query('[data-slot=agility-surface-parity]')}.append(' · late')`);
      await until(() => evaluate(`${line}.textContent`), (words) => / · (late|more in Proof)$/.test(words));
      await still();
      const later = await evaluate(STATE);
      deepEqual([later.drawn, later.found], [read.drawn, '']);
    }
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
    deepEqual([wrote.focus, wrote.label], [writing.focus, 'Show result'], 'the caret stays');
    ok(Math.abs(wrote.words - writing.words) <= 1, 'and the words');
    ok(writing.hint, 'the open text has its hint');
    ok(/^Check(ed\.| page is done:)/.test(wrote.drawn) && wrote.inWindow, `the bar says it: ${wrote.drawn}`);
    equal(wrote.hint, '', 'over the hint');
    await shot('writing');
    await press('x');
    ok(await evaluate("(document.activeElement.value ?? document.activeElement.textContent).includes('morex')"),
      'the letters go on');
    // The result is seen, with the text still open: its hint is back.
    await evaluate("document.getElementById('proof-status').scrollIntoView({ block: 'center', behavior: 'instant' })");
    await until(() => evaluate(STATE), ({ label, drawn, hint }) => label === 'Check page' && !drawn && hint);
    // An edit is a new page: the old result is gone, and so is the way to it.
    await press('Escape');
    await until(() => evaluate(WORD), (state) => /^Not/.test(state));
    await still();
    const edited = await evaluate(STATE);
    deepEqual([edited.label, edited.live], ['Check page', null]);
    equal(edited.note, '');
  });
}
