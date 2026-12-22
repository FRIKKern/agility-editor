// The page in a real Chrome for what it says of saving (../src/chrome/save-place.js): what stands in that place, and
// whether any of it lies over other words. For scripts/dev-save-words-beside.test.mjs and dev-save-words-note.test.mjs.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findChrome, startTestChrome } from '../scripts/lib/chrome.mjs';
import { freePort } from './chrome-env.mjs';
import { author } from './text-owner-author.mjs';

const DIR = process.env.AGILITY_EVIDENCE_DIR;
export const options = { skip: !findChrome(), timeout: 120000 };
export const REASON = 'The second paragraph is longer than this page allows. Make it shorter, or split it in two.';
/** The lines of words and the buttons in the place, in the bar and at the top of the canvas that meet, two by two, and
 * the note beside the page where it lies over the place. */
export const MEET = `(() => {
  const lines = [], editor = document.querySelector('bp-agility');
  const parts = [...document.querySelectorAll('#draft-error, #retry-save, #reset-status, #undo-reset, '
    + '[data-slot=agility-go-to-fix]'), editor.querySelector('[data-slot=agility-bar]'),
    editor.querySelector('[data-block-id] :is(h1, h2)')];
  for (const part of parts) {
    const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      // On a phone the bar hides some of its words in a box of 1 px, for a screen reader.
      if (node.parentElement.getBoundingClientRect().width <= 2) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const button = node.parentElement.closest('button'), rows = button ? [button.getBoundingClientRect()]
        : [...range.getClientRects()];
      for (const box of rows) {
        if (box.width > 1 && node.data.trim()) lines.push({ box, part, words: node.data.slice(0, 40) });
      }
    }
  }
  const note = editor.querySelector('[data-slot=agility-key-note]'), at = note?.getBoundingClientRect();
  const over = at?.width > 2 ? lines.filter(({ box, part }) => part.closest('[data-slot=agility-save-place]')
    && at.left < box.right && box.left < at.right && at.top < box.bottom && box.top < at.bottom) : [];
  // A px of rounding between two lines of one paragraph is none.
  const meet = ({ box: a }, { box: b }) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1
    && b.top < a.bottom - 1;
  return [...over.map(({ words }) => 'the note | ' + words), ...lines.flatMap((one, i) => lines.slice(i + 1)
    .filter((other) => meet(one, other) && !(one.part === other.part && one.part.matches('[data-slot=agility-bar]')))
    .map((other) => one.words + ' | ' + other.words))];
})()`;

/** @param {import('node:test').TestContext} t @param {number} [width] @param {number} [px] the browser's text size
 * @param {any[]} [blocks] */
export async function open(t, width = 1440, px = 16, blocks = undefined) {
  const port = await freePort();
  assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
  const a = await author(port, 'page', { width, ...blocks && { blocks } });
  t.after(() => a.close());
  await a.send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 0.8) } });
  await a.reload();
  const shot = async (/** @type {string} */ name) => {
    if (!DIR) return;
    await mkdir(DIR, { recursive: true });
    const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(DIR, `${name}-${width}${px > 16 ? '-200' : ''}.png`), Buffer.from(data, 'base64'));
  };
  const write = async (/** @type {string} */ words) => {
    await a.open('p1');
    await a.type(words);
    await a.press('Escape');
  };
  const top = () => a.evaluate(`${a.block('p2')}.getBoundingClientRect().top`);
  const spot = () => a.evaluate(`(() => { const r = ${a.block('p2')}.getBoundingClientRect();
    return { x: r.left + 5, y: r.top + 5 }; })()`);
  /** A pointer event on the second paragraph, as the browser sends it. @param {[string, number][]} events */
  const pointers = (events) => a.evaluate(`for (const [type, pointerId] of ${JSON.stringify(events)})
    ${a.block('p2')}.dispatchEvent(new PointerEvent(type, { pointerId, bubbles: true, composed: true }))`);
  return { ...a, shot, write, top, spot, pointers };
}

/** @typedef {Awaited<ReturnType<typeof open>>} SavePage */

/** @param {SavePage} a @param {string} name */
export async function clear(a, name) {
  await a.shot(name);
  assert.deepEqual(await a.evaluate(MEET), [], name);
}

/** The same with the page scrolled a little at a time, from its top until the place has left the window.
 * @param {SavePage} a @param {string} name */
export async function clearAnywhere(a, name) {
  await clear(a, name);
  const found = await a.evaluate(`(async () => {
    const place = document.querySelector('[data-slot=agility-save-place]'), found = [];
    for (let y = 0; place.getBoundingClientRect().bottom > 0 && y < 2000; y += 6) {
      scrollTo(0, y);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const met = ${MEET};
      if (met.length) found.push([y, ...met]);
      if (scrollY < y) break;
    }
    return found;
  })()`);
  if (found.length) {
    await a.evaluate(`scrollTo(0, ${found[Math.floor(found.length / 2)][0]})`);
    await a.react(200);
    await a.shot(`${name}-met`);
  }
  assert.deepEqual(found, [], name);
  await a.evaluate('scrollTo(0, 0)');
}
