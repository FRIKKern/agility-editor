// On a page with two to four columns, in a real browser: a key or a drag takes a block past a whole row, never on top
// of anything, and a drag lands where its dashed box stood. One Undo brings the page back.
import { deepEqual } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { columnsPage } from '../test-support/columns-page.mjs';
import { CANVAS, dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR, EDITOR = "document.querySelector('bp-agility')";
/** Which block is carried onto which, and whether over its upper or lower half. @type {[string, string, number][]} */
const DRAGS = [['quote', 'c0p', 0.1], ['quote', 'c1h', 0.1], ['quote', 'c0t', 0.9], ['button', 'c1p', 0.1],
  ['title', 'c0t', 0.9], ['title', 'c1p', 0.1], ['quote', 'title', 0.1], ['c1p', 'quote', 0.9], ['c0t', 'title', 0.1],
  ['c0p', 'c1p', 0.1]];
/** What is drawn in each block: every line of its words, and its pictures. Not the empty edge round it: a picture and
 * its own heading stand 8 px apart in a column (src/geometry/row-air.js), so their edges meet, and nothing drawn does.
 */
const DRAWN = `[...document.querySelectorAll('[data-slot=agility-canvas] [data-block-id]')].map((el) => {
  const boxes = [...el.querySelectorAll('img')].map((img) => img.getBoundingClientRect());
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (walk.nextNode()) if (walk.currentNode.data.trim()) {
    range.selectNodeContents(walk.currentNode);
    boxes.push(...range.getClientRects());
  }
  return [el.dataset.blockId, boxes.filter(({ width, height }) => width > 0 && height > 0)]; })`;
/** Blocks whose words or pictures are drawn on each other. */
const COVERED = `(() => { const all = ${DRAWN};
  const meet = (p, q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 2
    && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 2;
  return all.flatMap(([a, ps], i) => all.slice(i + 1).filter(([, qs]) => ps.some((p) => qs.some((q) => meet(p, q))))
    .map(([b]) => a + ' on ' + b)); })()`;
/** Moves the words of `c0h` up until they stand `over` px into its picture, and says what then covers what. */
const onto = (/** @type {number} */ over) => `(() => { const boxes = Object.fromEntries(${DRAWN});
  const up = Math.min(...boxes.c0h.map(({ top }) => top)) - Math.max(...boxes.c0p.map(({ bottom }) => bottom));
  const { style } = document.querySelector('[data-block-id=c0h]');
  style.translate = '0 ' + -(up + ${over}) + 'px';
  const covered = ${COVERED};
  style.translate = '';
  return [Math.round(up), covered]; })()`;

for (const n of [2, 3, 4]) for (const width of [1440, 390]) {
  test(`${n} columns at ${width} px: keys and drags go past a whole row`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const port = await freePort(), server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send } = tab, { open, box, block, carry, wait, draft } = dropper(tab, server.url);
    const saved = `${EDITOR}.readOnly === false && !document.querySelector('${GHOST}')`;
    /** Saved, and every block has come to rest: from the frame after a drop they glide past each other to their places
     * (src/canvas/held-blocks.js), and are drawn on each other on the way. */
    const settled = async () => {
      await wait(saved);
      await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
      await wait(`${saved} && !document.getAnimations().some(({ effect }) => effect?.target?.closest?.('${CANVAS}'))`);
    };
    const shot = async (/** @type {string} */ name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `${name}-${n}-${width}.png`), Buffer.from(data, 'base64'));
    };
    const stored = async () => (await draft()).section;
    const undone = async (/** @type {string} */ what) => {
      if (isDeepStrictEqual(await evaluate(`${EDITOR}.section`), columnsPage(n))) return;
      await evaluate(`${EDITOR}.undo()`);
      const end = Date.now() + 8000;
      while (!isDeepStrictEqual(await stored(), columnsPage(n)) && Date.now() < end) await setTimeout(50);
      deepEqual(await stored(), columnsPage(n), `${what}: one Undo`);
    };
    const bad = [];

    // The page as it is covers nothing. A heading a few px into its picture is caught, and one that only touches isn't.
    await open(width, 2400, 16, false, columnsPage(n));
    const [apart, few] = await evaluate(onto(5)), [, touching] = await evaluate(onto(0));
    t.diagnostic(`the picture's words begin ${apart} px under it`);
    deepEqual([await evaluate(COVERED), few, touching], [[], ['c0p on c0h'], []], 'what is caught');

    for (const [id, name, times] of /** @type {[string, string, number][]} */ ([['quote', 'ArrowUp', 1],
      ['quote', 'ArrowUp', 2], ['title', 'ArrowDown', 1], ['title', 'ArrowDown', 7], ['c1p', 'ArrowUp', 1],
      ['c1t', 'ArrowUp', 1], ['c0t', 'ArrowDown', 2], ['button', 'ArrowUp', 7]])) {
      await open(width, 2400, 16, false, columnsPage(n));
      await evaluate(`${EDITOR}.focusBlock('${id}')`);
      // Alt is held for all the presses, which makes them one step.
      for (let i = 0; i < times; i++) for (const type of ['rawKeyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, key: name, code: name, modifiers: 1 });
      }
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft' });
      await settled();
      await evaluate(`new Promise((done) => setTimeout(done, 700))`); // A row of keys ends after 600 ms.
      await settled();
      const on = await evaluate(COVERED), what = `${id} ${name} ${times}`;
      t.diagnostic(`${what}: ${on.join(', ') || 'clear'}`);
      if (on.length) bad.push(what);
      if (id === 'c1p' || (id === 'quote' && times === 1)) await shot(`key-${id}`);
      await undone(what);
    }
    for (const [id, over, part] of DRAGS) {
      await open(width, 2400, 16, false, columnsPage(n));
      const at = await block(over), what = `${id} dragged onto ${over}`;
      const held = await carry(id, { x: at.x, y: at.y + at.h * part }), from = await box(CANVAS);
      if (id === 'quote' && over === 'c0p') await shot('carried');
      await held.let();
      await settled();
      await evaluate(`new Promise((done) => setTimeout(done, 150))`);
      // From the canvas: a line above it can come and go while the page is saved.
      const landed = await block(id), to = await box(CANVAS), on = await evaluate(COVERED);
      const away = Math.round(Math.hypot(landed.x - to.x - held.shown.x + from.x,
        landed.y - to.y - held.shown.y + from.y));
      t.diagnostic(`${what}: ${on.join(', ') || 'clear'}, ${away} px from its box`);
      if (on.length || away > 1) bad.push(what);
      if (id === 'quote' && over === 'c0p') await shot('landed');
      await undone(what);
    }
    // A copy has no row to go past: laid on one it is not made. The box stands where the block does, and it says why.
    await open(width, 2400, 16, false, columnsPage(n));
    const over = await block('c0p'), home = await block('quote');
    const copy = await carry('quote', { x: over.x, y: over.y + 10 }, { modifiers: 1 });
    await shot('refused');
    await copy.let();
    await settled();
    t.diagnostic(`a copy on the row: box ${Math.round(copy.shown.y - home.y)} px from the block`);
    if (Math.abs(copy.shown.y - home.y) > 12 || Math.abs(copy.shown.h - home.h) > 24) bad.push('a refused copy');
    if (!(await evaluate("document.querySelector('[data-slot=agility-key-note]').textContent"))
      .startsWith('That would cover Image')) bad.push('no words about it');
    await shot('refused-said');
    deepEqual(await evaluate(`${EDITOR}.section`), columnsPage(n));
    deepEqual(bad, [], 'moves that end on another block, or away from their dashed box');
  });
}
