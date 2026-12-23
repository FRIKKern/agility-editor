// A block carried past a row of columns lands where its dashed box stood. The space round the row (geometry/row-air.js)
// goes to whatever comes to stand after it, so it moves while the block is carried, over many places in one drag. With
// AGILITY_EVIDENCE_DIR set it saves columns-carried-<width>-<what>.png there, and the same landed.
import { notDeepEqual, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { openTab } from '../src/element/chrome-harness.mjs';
import { freePort } from '../test-support/chrome-env.mjs';
import { columnsPage } from '../test-support/columns-page.mjs';
import { dropper, GHOST } from '../test-support/drops.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
/** What is carried, and the block whose top it is held at: it goes above that one. */
const DROPS = /** @type {const} */ ([['button', 'quote'], ['button', 'c0p'], ['quote', 'c0p'], ['quote', 'title']]);

for (const width of [1440, 390]) {
  test(`past a row of columns a block lands where it was shown, ${width} px`, {
    skip: !findChrome(), timeout: 180000,
  }, async (t) => {
    const port = await freePort(), server = await startDevServer(0);
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally { await stopOwnedChrome(port, pid); await server.close(); }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { open, block, carry, draft, wait } = dropper(tab, server.url);
    const shot = async (/** @type {string} */ name) => {
      if (!CAPTURES) return;
      await mkdir(CAPTURES, { recursive: true });
      const { data } = await tab.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(CAPTURES, `columns-${name}.png`), Buffer.from(data, 'base64'));
    };
    const places = async () => (await draft()).section.layout.frames[width === 390 ? 'compact' : 'wide'].places;
    for (const [id, at] of DROPS) {
      const name = `${id} above ${at}`, file = `${width}-${id}-${at}`;
      await open(width, 4600, 16, true, columnsPage(3));
      const before = await places(), { x, y } = await block(at), held = await carry(id, { x, y });
      ok(held.shown, `${name}: a dashed box`);
      await shot(`carried-${file}`);
      await held.let();
      await wait(`document.querySelector('bp-agility').readOnly === false && !document.querySelector('${GHOST}')`);
      const landed = await block(id), { shown } = held;
      await shot(`landed-${file}`);
      t.diagnostic(`${name}: ${Math.round(landed.y + landed.scroll - shown.y - shown.scroll)} px from the box`);
      notDeepEqual(await places(), before, `${name}: it moved`);
      for (const side of ['x', 'w', 'h']) ok(Math.abs(landed[side] - shown[side]) <= 1, `${name}: ${side}`);
      ok(Math.abs(landed.y + landed.scroll - shown.y - shown.scroll) <= 1, `${name}: where the box stood`);
    }
  });
}
