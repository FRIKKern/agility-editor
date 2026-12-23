// A move does what the page showed and said, in a real browser: a drop below everything takes the phone along, one that
// changes nothing is no step, a long text is passed at its middle, and the dashed box stands where the block lands.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { columnsPage } from '../test-support/columns-page.mjs';
import { CANVAS, dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR, EDITOR = "document.querySelector('bp-agility')";
const reads = (/** @type {any} */ section) => section.blocks.map((/** @type {any} */ { id }) => id).join(' ');

/** Two pictures, then words of very different heights, in one column. */
function longText() {
  const page = columnsPage(1), sentence = 'The boats lie along the pier until the ice is gone. ';
  page.blocks = [page.blocks[0], page.blocks[1], { ...page.blocks[1], id: 'second' },
    { id: 'short', type: 'paragraph', text: 'Rent a boat for an hour.' },
    { id: 'long', type: 'paragraph', text: sentence.repeat(40) },
    { id: 'last', type: 'paragraph', text: 'Closed on Mondays.' }];
  const at = (/** @type {number} */ from, /** @type {number} */ to) => Object.fromEntries(page.blocks.map(
    (/** @type {any} */ { id }, /** @type {number} */ i) => [id, { area: [i + 1, from, i + 2, to] }]));
  page.layout.frames.wide.places = at(5, 21);
  page.layout.frames.compact.places = at(1, 9);
  return page;
}

for (const width of [1440, 390]) for (const font of [16, 32]) {
  test(`${width} px, text ${font} px: drops and keys do what was shown`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const port = await freePort(), server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send } = tab, { open, box, block, carry, wait } = dropper(tab, server.url);
    const frame = width === 390 ? 'compact' : 'wide', other = frame === 'wide' ? 'compact' : 'wide';
    const section = () => evaluate(`${EDITOR}.section`), note = () => evaluate(
      "document.querySelector('[data-slot=agility-key-note]')?.textContent ?? ''");
    const settled = async () => {
      await wait(`${EDITOR}.readOnly === false && !document.querySelector('${GHOST}')`);
      await evaluate('new Promise((done) => setTimeout(done, 200))');
    };
    const shot = async (/** @type {string} */ name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `moves-${name}-${width}-${font}.png`), Buffer.from(data, 'base64'));
    };
    /** Carries `id` by `down` px and lets go. Says how far from its box it landed.
     * @param {string} id @param {number} down @param {string} [name] of a picture */
    async function drop(id, down, name = '') {
      const from = await block(id), held = await carry(id, { x: from.x, y: from.y + down }), was = await box(CANVAS);
      if (name) await shot(`${name}-held`);
      await held.let();
      await settled();
      if (name) await shot(name);
      // From the canvas: a line above it can come and go.
      const now = await block(id), at = await box(CANVAS), { shown } = held;
      return Math.round(Math.max(Math.abs(now.y - at.y - shown.y + was.y), Math.abs(now.h - shown.h)));
    }

    // Below everything on a page with columns.
    await open(width, 5200, font, false, columnsPage(2));
    const end = await box(CANVAS), quote = await block('quote');
    const away = await drop('quote', end.y + end.h + 60 - quote.y, 'below');
    ok(away <= 1, `${away} px from its box`);
    const below = await section();
    if (frame === 'wide') {
      ok(reads(below).endsWith('button quote'));
      const { quote: last, button } = below.layout.frames[other].places;
      ok(last.area[0] >= button.area[2], 'the phone page has it last too');
    } else ok(below.layout.frames.compact.places.quote.area[0] >= below.layout.frames.compact.places.button.area[2]);
    t.diagnostic(await note());

    // Once more: it is last already, and nothing is stored.
    const rev = await evaluate(`${EDITOR}.rev`);
    await drop('quote', 120, 'still');
    deepEqual([await section(), await evaluate(`${EDITOR}.rev`)], [below, rev]);
    ok(/is already the last block/.test(await note()), await note());
    await evaluate(`${EDITOR}.undo()`);
    await settled();
    equal(reads(await section()), reads(columnsPage(2)), 'one Undo takes back the drop before');

    // A short text and a long one below it.
    await open(width, 5200, font, false, longText());
    const long = await block('long'), short = await block('short');
    ok(long.h > short.h * 4, 'one text is long');
    const middle = long.y + long.h / 2 - short.y - Math.min(14, short.h / 2);
    ok(await drop('short', middle - 12, 'before') <= 1);
    equal(reads(await section()), reads(longText()), 'before its middle it lands where it was');
    const landed = await drop('short', middle + 12, 'past');
    ok(landed <= 1, `${landed} px from its box`);
    ok(reads(await section()).endsWith('long short last'));

    if (frame !== 'compact') return;
    // A block that has no place of its own on the phone.
    const page = longText();
    delete page.layout.frames.compact.places.last;
    await open(width, 5200, font, false, page);
    await evaluate(`${EDITOR}.focusBlock('last')`);
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key: 'ArrowUp', code: 'ArrowUp', modifiers: 1 });
    }
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft' });
    await settled();
    ok((await block('last')).y < (await block('long')).y, 'the phone page shows it above the long text');
    ok(/Block 5 of 6\./.test(await note()), await note());
    await shot('no-place');
  });
}
