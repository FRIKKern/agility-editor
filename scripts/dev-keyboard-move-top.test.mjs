// Polish window 74, by real key presses. Slice 1: Alt+Down on the top heading said "Row 2", then the row it left closed
// and the heading sat in row 1 again, with the paragraph slid up under it; a Space lift's drop did the same. The words
// now name the row it lands in once that row closes, as a drag lands it, the heading never jumps, and the saved draft
// agrees with the screen. Slice 2: Alt+Left at column 1 was taken and said nothing; it now says why. Polish window 78:
// the row the heading leaves stays while it sits on the paragraph, so it lands a row down and says the overlap.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { ciFont, pressWhenStill } from '../test-support/chrome-env.mjs';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
const NOTE = 'bp-agility [data-slot=agility-key-note]';
const CANVAS = 'bp-agility [data-slot=agility-canvas]';
const HEADING = `${CANVAS} [data-block-id=h1]`;
const ALT = 1;
// Each block's drawn [row, column, row end, column end], from its grid area.
const BLOCKS = `${CANVAS} > [data-slot=agility-block]`;
const DRAWN = `Object.fromEntries([...document.querySelectorAll('${BLOCKS}')].map((node) => [
  node.dataset.blockId ?? node.querySelector('[data-block]')?.dataset.block,
  getComputedStyle(node).gridArea.split(' / ').map(Number),
]))`;

test('a move off the top row lands where its words say, and a move with nowhere to go says why', {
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
  const { evaluate, send, key } = tab;
  await ciFont(send);
  // A failed save asks "Leave page?" on the next navigation; the test never waits on that prompt (its save waits fail).
  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',
    { source: "addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true)" });
  const wait = async (/** @type {string} */ condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      assert.ok(Date.now() < deadline, `${condition} never held`);
    }
  };
  const note = () => evaluate(`document.querySelector('${NOTE}')?.textContent ?? ''`);
  const rev = () => evaluate(`${EDITOR}.rev`);
  const saved = (/** @type {string} */ was) => wait(`${EDITOR}.rev !== '${was}' && !${EDITOR}.readOnly`);
  const draft = async (/** @type {string} */ frame) => {
    const { section } = await (await fetch(new URL('/api/draft', server.url))).json();
    return Object.fromEntries(Object.entries(section.layout.frames[frame].places).map(([id, p]) => [id, p.area]));
  };
  /** The row and column the words name. @param {string} said */
  const named = (said) => (said.match(/Row (\d+), column (\d+)\./) ?? []).slice(1).map(Number);
  const focusShows = () => evaluate(`document.activeElement?.dataset.blockId === 'h1'
    && document.activeElement.matches(':focus-visible')`);
  const shot = async (/** @type {string} */ name) => {
    const dir = process.env.AGILITY_EVIDENCE_DIR;
    if (!dir) return;
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const openPage = async (/** @type {number} */ width, /** @type {string} */ frame, /** @type {string} */ theme) => {
    await send('Page.navigate', { url: 'about:blank' });
    await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    const body = JSON.stringify({ section: createM1Page(), fields: [] });
    assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
    assert.equal((await send('Page.navigate', { url: new URL('/', server.url).href })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false && ${EDITOR}.frame === '${frame}'`);
    await evaluate('document.fonts.ready.then(() => true)');
    await pressWhenStill(tab, HEADING, { name: 'the heading' });
    await tab.closeText();
    assert.equal(await note(), '', 'the status is there, empty, before it first speaks');
  };

  /** @type {[number, string, string][]} */
  const altDown = [[1440, 'wide', 'light'], [390, 'compact', 'dark']];
  for (const [width, frame, theme] of altDown) {
    await t.test(`Alt+Down on the top heading, ${width} ${theme}`, async () => {
      await openPage(width, frame, theme);
      const was = await rev();
      await key('ArrowDown', 'ArrowDown', ALT);
      const said = await note();
      assert.match(said, /^Row 2, column \d+\. Lies under Paragraph/);
      const shown = await evaluate(DRAWN);
      await shot(`alt-down-${width}-${theme}`);
      await saved(was);
      const after = await draft(frame);
      assert.deepEqual(after.h1.slice(0, 2), named(said), 'the heading is where the words say');
      assert.deepEqual(shown.h1, after.h1, 'the heading never jumps: it is drawn where it lands');
      assert.deepEqual(await evaluate(DRAWN), after, 'the screen agrees with the saved draft');
      assert.equal(await focusShows(), true, 'focus stays on the moved heading, with its ring');
      await shot(`alt-down-saved-${width}-${theme}`);
    });
  }

  /** @type {[number, string, string][]} */
  const drops = [[1440, 'wide', 'dark'], [390, 'compact', 'light']];
  for (const [width, frame, theme] of drops) {
    await t.test(`Space, Down, Down, Space on the top heading, ${width} ${theme}`, async () => {
      await openPage(width, frame, theme);
      const was = await rev();
      for (const k of [' ', 'ArrowDown', 'ArrowDown']) await key(k, k === ' ' ? 'Space' : k);
      await key(' ', 'Space');
      const said = await note();
      assert.match(said, /^Dropped Heading “.+”\. Row 3, column \d+\. Lies under Paragraph\. Undo takes it back/);
      await saved(was);
      const after = await draft(frame);
      assert.deepEqual(after.h1.slice(0, 2), named(said), 'the drop lands where its words say');
      assert.deepEqual(await evaluate(DRAWN), after, 'the screen agrees with the saved draft');
      assert.equal(await focusShows(), true);
      await shot(`space-drop-${width}-${theme}`);
    });
  }

  /** @type {[number, string, string, number][]} */
  const edges = [[390, 'compact', 'light', 1], [1440, 'wide', 'dark', 2]];
  for (const [width, frame, theme, presses] of edges) {
    await t.test(`Alt+Left at column 1 says why, ${width} ${theme}`, async () => {
      await openPage(width, frame, theme);
      const before = await draft(frame);
      for (let i = 0; i < presses; i++) {
        const was = await rev();
        await key('ArrowLeft', 'ArrowLeft', ALT);
        // Alt's release ends the run; the editor takes no key while that move saves, so the next press waits.
        if (i < presses - 1) await saved(was);
      }
      assert.match(await note(), /^Heading “.+” is already at the left edge\.$/);
      await pause(800); // longer than a key run, so a move would have saved by now
      assert.equal((await draft(frame)).h1[1], 1);
      if (presses === 1) assert.deepEqual(await draft(frame), before, 'nothing moved');
      assert.equal(await focusShows(), true);
      await shot(`left-edge-${width}-${theme}`);
    });
  }
});
