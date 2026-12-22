// A block lands where its dashed box stood, on a page where a row with a picture is many times taller than the others.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { CANVAS, DROPS, dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;

/** @param {import('node:test').TestContext} t */
async function start(t) {
  const port = await freePort(), server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const shot = async (/** @type {string} */ name) => {
    if (!CAPTURES) return;
    await mkdir(CAPTURES, { recursive: true });
    const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(CAPTURES, `${name}.png`), Buffer.from(data, 'base64'));
  };
  return { tab, shot, ...dropper(tab, server.url) };
}

// A window as tall as the page, so nothing scrolls; and one with 200 % text.
for (const [width, font] of [[1440, 16], [390, 16], [1440, 32], [390, 32]]) {
  test(`ten drops land where their dashed box stood, ${width} px, text ${font} px`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { open, drop } = await start(t);
    for (const [id, at, side] of DROPS) {
      await open(width, 4600, font);
      const did = await drop(id, at, side), name = `${id} ${side} ${at}`;
      t.diagnostic(`${name}: ${did.page} px down, ${did.across} px across, ${did.off} px off ${at}`);
      ok(did.saved && did.shown, `${name}: a drop with a dashed box`);
      ok(Math.abs(did.page) <= 1 && Math.abs(did.across) <= 1, `${name}: landed ${did.across}, ${did.page} px away`);
      ok(Math.abs(did.shown.w - did.landed.w) <= 1 && Math.abs(did.shown.h - did.landed.h) <= 1, `${name}: its size`);
      ok(Math.abs(did.off) <= 1, `${name}: ${did.off} px from where it was held`);
    }
  });
}

test('in an ordinary window: scrolled, over other words, and one Undo', {
  skip: !findChrome(), timeout: 120000,
}, async (t) => {
  const { tab: { evaluate }, open, block, box, carry, draft, wait, shot } = await start(t);
  const editor = "document.querySelector('bp-agility')";
  const note = () => evaluate("document.querySelector('[data-slot=agility-key-note]')?.textContent ?? ''");
  const areas = async () => (await draft()).section.layout.frames;
  for (const width of [1440, 390]) {
    await open(width, 900);
    await evaluate(`${editor}.select(['blue'])`); // The panel comes up, and the page settles, before anything is held.
    await evaluate(`document.querySelector('[data-block-id=red]').scrollIntoView({ block: 'start' });
      scrollBy(0, -120)`);
    const near = await block('red'), before = await areas(), kept = () => evaluate(`[scrollY,
      document.querySelector('${CANVAS}').getBoundingClientRect().height,
      document.querySelector('[data-block-id=red]').getBoundingClientRect().top]`);
    const still = await kept(), drawn = [];
    const held = await carry('blue', { x: near.x + near.w, y: near.y }, async () => { drawn.push(await kept()); });
    for (const each of drawn) deepEqual(each, still, `${width}: nothing moves while a block is carried`);
    await shot(`carried-${width}`);
    await held.let();
    await wait(`${editor}.readOnly === false && !document.querySelector('${GHOST}')`);
    const landed = await block('blue');
    ok(Math.abs(landed.y + landed.scroll - held.shown.y - held.shown.scroll) <= 1, `${width}: where the box was`);
    equal(await note(), '', `${width}: nothing to say about a drop on free ground`);
    equal(await evaluate(`document.querySelectorAll('${CANVAS}').length`), 1, 'the hidden page is gone');
    await shot(`landed-${width}`);
    await evaluate(`${editor}.undo()`);
    await wait(`${editor}.readOnly === false`);
    deepEqual(await areas(), before, `${width}: one Undo`);

    await open(width, 3600);
    const title = await block('title'), over = await carry('blue', { x: title.x, y: title.y });
    await over.let();
    await wait(`${editor}.readOnly === false && !document.querySelector('${GHOST}')`);
    equal(await note(), 'Moved Image “Picture blue”. Overlaps Heading “A quiet day”: one hides part of the other.',
      `${width}: said once, as a key says it`);
    const on = await box('[data-block-id=blue]');
    ok(Math.abs(on.y - over.shown.y) <= 1, `${width}: over the title, as shown`);
  }
});
