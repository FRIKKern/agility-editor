import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const NOTE = 'bp-agility [data-slot=agility-key-note]';
const PARAGRAPH = 'bp-agility [data-slot=agility-canvas] [data-block-id=p1]';
const OVERLAP = /^Row \d+, column \d+\. Overlaps .+: one hides part of the other\.$/;

test('a Space lift, its arrows and drop, and an Alt+Down onto another block are said and shown as they happen', {
  skip: !findChrome(), timeout: 180000,
}, async (t) => {
  const port = await freePort();
  const server = await startDevServer(0);
  let pid, tab;
  t.after(async () => {
    try { await tab?.close(); } finally {
      try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
    }
  });
  pid = await startTestChrome(t, port);
  tab = await openTab(port);
  const { evaluate, send, key, click } = tab;
  const wait = async (/** @type {string} */ condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      assert.ok(Date.now() < deadline, condition);
    }
  };
  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? null`);
  const shot = async (/** @type {string} */ name) => {
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
  };

  for (const width of [390, 1440]) {
    for (const theme of ['light', 'dark']) {
      await t.test(`${width} ${theme}`, async () => {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
        const body = JSON.stringify({ section: createM1Page(), fields: [] });
        const put = await fetch(new URL('/api/draft', server.url), { method: 'PUT', body });
        assert.equal(put.status, 200);
        const { rev } = await put.json();
        const url = new URL('/', server.url).href;
        assert.equal((await send('Page.navigate', { url })).errorText, undefined);
        await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
        await evaluate('document.fonts.ready.then(() => true)');
        await evaluate(`document.querySelector('${PARAGRAPH}').scrollIntoView({ block: 'center' }); true`);
        await click(PARAGRAPH);
        assert.equal(await evaluate('document.activeElement?.dataset.blockId'), 'p1');
        assert.equal(await note(), '', 'the status is there, empty, before it first speaks');
        assert.equal(await evaluate(`document.querySelector('${NOTE}').getAttribute('role')`), 'status');

        // Space lifts, an arrow moves, Space drops: each is said.
        await key(' ', 'Space');
        assert.match(await note(), /^Lifted Paragraph “.+”\. Arrows move, Space drops, Escape puts back$/);
        await key('ArrowDown');
        assert.match(await note(), /^Row \d+, column \d+\./);
        await key(' ', 'Space');
        assert.match(await note(), /^Dropped Paragraph “.+”$/);
        await wait(`${EDITOR}.rev === '${Number(rev) + 1}'`);
        await key('z', 'KeyZ', 2);
        await wait(`${EDITOR}.rev === '${Number(rev) + 2}'`);

        // Alt+Down until the paragraph lands on the next block: the words come with the press that overlaps.
        let said = '', at = Number(rev) + 2;
        for (let press = 0; press < 3 && !OVERLAP.test(said); press++) {
          await key('ArrowDown', 'ArrowDown', 1);
          said = await note();
          // Alt's release ends the run and saves it; the next press waits for the save, as a person's would.
          await wait(`${EDITOR}.rev === '${++at}'`);
        }
        assert.match(said, OVERLAP);
        assert.equal(await evaluate('document.activeElement?.dataset.blockId'), 'p1', 'focus stays on the block');
        const box = await evaluate(`(() => {
          const note = document.querySelector('${NOTE}');
          const { top, bottom, left, right } = note.getBoundingClientRect();
          return { top, bottom, left, right, position: getComputedStyle(note).position };
        })()`);
        assert.equal(box.position, 'sticky');
        const seen = JSON.stringify(box);
        assert.ok(box.top >= 0 && box.bottom <= 844 && box.bottom > box.top, `the words are in view: ${seen}`);
        assert.ok(box.left >= 0 && box.right <= width, `no sideways overflow: ${seen}`);
        assert.equal(await evaluate('document.scrollingElement.scrollWidth <= innerWidth'), true);
        await shot(`overlap-${width}-${theme}`);

        // Another block selected: the words go, so they never describe a block the author has left.
        await click('bp-agility [data-slot=agility-canvas] [data-block-id=h1]');
        await wait(`document.querySelector('${NOTE}').textContent === ''`);
      });
    }
  }
});
