// The way back to the wide page's order, in Chrome: View's button, its last place, the words after a wide move with
// their button, and a page with columns before and after the press. At 1440 and 390 px, light and dark, and 200 % text.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { columnsPage } from '../test-support/columns-page.mjs';
import { dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR, EDITOR = "document.querySelector('bp-agility')";
const VIEW = '[data-slot=agility-view] button', FIELD = '[data-slot=agility-phone-order]';
const PRESS = `${FIELD} [data-slot=button]`;
const WAY = '[data-slot=agility-said-line] ui-button[aria-label="Follow the wide page"] [data-slot=button]';

/** Two columns. On the phone the blocks named stand first, in their order. @param {string[]} first */
function own(first) {
  const page = columnsPage(2), { places } = page.layout.frames.compact;
  const ids = page.blocks.map((/** @type {any} */ { id }) => id)
    .filter((/** @type {string} */ id) => !first.includes(id));
  [...first, ...ids].forEach((id, i) => { places[id].area = [i + 1, 1, i + 2, 9]; });
  return page;
}

for (const [width, font] of [[1440, 16], [390, 16], [390, 32]]) for (const scheme of ['light', 'dark']) {
  test(`${width} px, text ${font} px, ${scheme}: the way back is told, pressed and undone`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const port = await freePort(), server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send } = tab, { open, box, wait } = dropper(tab, server.url);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    const settled = async () => {
      await wait(`${EDITOR}.readOnly === false && !document.querySelector('${GHOST}')`);
      await evaluate('new Promise((done) => setTimeout(done, 300))');
    };
    const shot = async (/** @type {string} */ name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
      const file = join(CAPTURES, `phone-order-${name}-${width}-${font}-${scheme}.jpg`);
      await writeFile(file, Buffer.from(data, 'base64'));
    };
    const click = async (/** @type {string} */ selector) => {
      await evaluate(`document.querySelector('${selector}').scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
      const { x, y, w, h } = await box(selector), at = { x: x + w / 2, y: y + h / 2, button: 'left', clickCount: 1 };
      ok(await evaluate(`document.querySelector('${selector}').contains(document.elementFromPoint(${at.x}, ${at.y}))`),
        `${selector} can be pressed`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', buttons: 1, ...at });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', buttons: 0, ...at });
      await settled();
    };
    const text = (/** @type {string} */ selector) =>
      evaluate(`document.querySelector('${selector}')?.textContent ?? ''`);
    const note = () => text('[data-slot=agility-key-note]');
    /** Nothing in the menu or the words runs out of the window. @param {string} selector */
    const inside = async (selector) => {
      const { x, w } = await box(selector);
      ok(x >= 0 && x + w <= width + 1, `${selector}: ${x} to ${x + w}`);
    };
    const phone = `(() => { const { places } = ${EDITOR}.section.layout.frames.compact;
      return Object.keys(places).sort((a, b) => places[a].area[0] - places[b].area[0]).join(' '); })()`;

    // One block, then three, with View open.
    for (const [name, first] of /** @type {const} */ ([['three', ['button', 'quote', 'c1t']], ['one', ['quote']]])) {
      await open(width, 900, font, false, own([...first]));
      await evaluate(`${EDITOR}.frame = 'compact'`);
      await settled();
      // Whole, or how many are on: never a part of a word.
      equal(await text(VIEW), font > 16 ? 'View (1)' : 'View: own order');
      equal(await evaluate(`(() => { const v = document.querySelector('${VIEW}');
        return v.scrollWidth > v.clientWidth; })()`), false, 'nothing is cut');
      await inside(VIEW);
      await shot(`shut-${name}`);
      await click(VIEW);
      await inside(FIELD);
      match(await text(FIELD), name === 'one' ? /is block 1 there, and block 8 on the wide page\./
        : /3 blocks stand in other places than on the wide page\./);
      await shot(`view-${name}`);
    }

    // The wide page is also read in another order than it stands: one press puts both right.
    const other = own(['quote']), { places } = other.layout.frames.wide;
    [places.quote.area, places.button.area] = [places.button.area, places.quote.area];
    await open(width, 900, font, false, other);
    await evaluate(`${EDITOR}.frame = 'compact'`);
    await settled();
    await click(VIEW);
    await inside(FIELD);
    match(await text(FIELD), /Email also has Paragraph “quote” in another place than you see it on the wide page\./);
    await evaluate(`document.querySelector('${PRESS}').scrollIntoView({ block: 'end', behavior: 'instant' })`);
    await shot('view-both');
    await click(PRESS);
    equal(await note(), 'The phone page and Email follow the wide page again.');
    await shot('both-after');
    await open(width, 900, font, false, own(['quote']));
    await evaluate(`${EDITOR}.frame = 'compact'`);
    await settled();
    await click(VIEW);

    // The press, on the phone page, and its Undo.
    const before = await evaluate(`${EDITOR}.section`);
    await shot('compact-before');
    await click(PRESS);
    equal(await evaluate(phone), before.blocks.map((/** @type {any} */ { id }) => id).join(' '));
    equal(await note(), 'The phone page follows the wide page again. 1 block moved.');
    equal(await text(VIEW), 'View');
    ok(await evaluate(`document.querySelector('${VIEW}') === document.activeElement`), 'focus stays at View');
    await shot('compact-after');
    await evaluate(`${EDITOR}.undo()`);
    await settled();
    deepEqual(await evaluate(`${EDITOR}.section`), before);

    // After a wide move, beside the words. The bar's own row doesn't move.
    await evaluate(`${EDITOR}.frame = 'wide'`);
    await settled();
    // On a phone also in Wide, where the message has no room for the button. At large text Wide is a choice there.
    equal(await text(VIEW), width === 1440 ? 'View' : font > 16 ? 'View (2)' : 'View: own order');
    await evaluate(`${EDITOR}.focusBlock('quote')`);
    const at = await box('[data-slot=agility-bar] [data-slot=toolbar]');
    for (const type of ['rawKeyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, key: 'ArrowDown', code: 'ArrowDown', modifiers: 1 });
    }
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Alt', code: 'AltLeft' });
    await settled();
    match(await note(), /The phone page keeps its own order\.$/);
    const beside = await evaluate(`document.querySelector('${WAY}').getClientRects().length > 0`);
    equal(beside, width === 1440, 'the button stands there only on one line with the words');
    if (beside) await inside(WAY);
    const now = await box('[data-slot=agility-bar] [data-slot=toolbar]');
    ok(Math.abs(now.x - at.x) <= 1, 'the buttons stay where they are');
    const { h: high } = await box('[data-slot=agility-bar]');
    t.diagnostic(`the bar: ${high} px high with the words`);
    if (font === 16) ok(high < 70, 'the words take no more room than one line');
    await shot('after-wide-move');
    if (!beside) return;
    await click(WAY);
    match(await note(), /^The phone page follows the wide page again\. \d blocks? moved\.$/);
    ok(await evaluate(`getComputedStyle(document.querySelector('${FIELD}')).display === 'none'`));
    await shot('after-follow');
  });
}
