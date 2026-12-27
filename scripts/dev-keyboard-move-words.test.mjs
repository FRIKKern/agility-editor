import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';
import { longMovePage, moveFocus } from './lib/key-move-focus.mjs';

const EDITOR = 'document.querySelector("bp-agility")';
import { NOTE } from '../test-support/page-row.mjs';
const PARAGRAPH = 'bp-agility [data-slot=agility-canvas] [data-block-id=p1]';
// A move closes the rows it leaves empty, as a drag does, and then says so (at 390 the paragraph is alone in its rows).
const CLOSED = String.raw`( The (\d+ )?empty rows? above it closes?\.)?`;
const OVERLAP = new RegExp(String.raw`^Row \d+, column \d+\.${CLOSED} (Covers|Lies under) .+\. `
  + String.raw`(Undo|Escape) takes it back\.$`);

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
  const { evaluate, send, key, chooseBlock } = tab;
  const wait = async (/** @type {string} */ condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      if (Date.now() < deadline) continue;
      const seen = await evaluate(`JSON.stringify({ rev: ${EDITOR}.rev, focus: document.activeElement?.dataset.blockId
        ?? document.activeElement?.localName, frame: ${EDITOR}.frame, errors: window.editorErrors,
        saveError: document.getElementById('draft-error')?.textContent, readOnly: ${EDITOR}.readOnly,
        log: window.pageLog,
        note: document.querySelector('${NOTE}')?.textContent })`);
      assert.fail(`${condition} never held; saw ${seen}`);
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

  await send('Page.enable');
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.editorErrors = []; window.pageLog = [];
    addEventListener('bp-agility:error', (ev) => editorErrors.push(ev.detail), true);
    addEventListener('bp-agility:ops', (ev) => pageLog.push('ops ' + ev.detail.rev), true);
    const fetched = fetch;
    window.fetch = async (url, init) => {
      const res = await fetched(url, init);
      pageLog.push((init?.method ?? 'GET') + ' ' + url + ' ' + res.status);
      return res;
    };` });
  const openPage = async (width, frame, theme, section = createM1Page()) => {
    // The last page goes first, so nothing it does on a resize can race the fresh draft.
    await send('Page.navigate', { url: 'about:blank' });
    await wait(`location.href === 'about:blank' && document.readyState === 'complete'`);
    await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
    const body = JSON.stringify({ section, fields: [] });
    assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
    const url = new URL('/', server.url).href;
    assert.equal((await send('Page.navigate', { url })).errorText, undefined);
    await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false`);
    // The editor fits its frame to the window after load; a lift begun before that would be put back.
    await wait(`${EDITOR}.frame === '${frame}'`);
    await evaluate('document.fonts.ready.then(() => true)');
  };
  for (const [width, frame] of [[390, 'compact'], [1440, 'wide']]) {
    for (const theme of ['light', 'dark']) {
      await t.test(`${width} ${theme}`, async () => {
        await openPage(width, frame, theme);
        await evaluate(`document.querySelector('${PARAGRAPH}').scrollIntoView({ block: 'center' }); true`);
        await chooseBlock(PARAGRAPH);
        assert.equal(await evaluate('document.activeElement?.dataset.blockId'), 'p1');
        assert.equal(await note(), '', 'the status is there, empty, before it first speaks');
        assert.equal(await evaluate(`document.querySelector('${NOTE}').getAttribute('role')`), 'status');

        // Space lifts, an arrow moves, Space drops: each is said.
        await key(' ', 'Space');
        assert.match(await note(), /^Lifted Paragraph “.+”\. Arrows move, Space drops, Escape puts back$/);
        await key('ArrowDown');
        const lifted = await note();
        assert.match(lifted, /^Row \d+, column \d+\./);
        let rev = await evaluate(`${EDITOR}.rev`);
        await key(' ', 'Space');
        // At 390 the drop lands on the image: it says so, as Alt+Down does (polish window 78).
        const dropped = String.raw`^Dropped Paragraph “.+”(\. Row \d+, column \d+\.${CLOSED}`
          + String.raw`( (Covers|Lies under) .+\. (Undo|Escape) takes it back\.)?)?$`;
        assert.match(await note(), new RegExp(dropped));
        await wait(`${EDITOR}.rev !== '${rev}' && !${EDITOR}.readOnly`);

        // Alt+Down until the paragraph lands on the next block: the words come with the press that overlaps, once.
        // At 390 the lift's arrow already landed it on the image and said so, and the drop leaves it there, so the
        // next press keeps the overlap and says only where the block is.
        const begun = OVERLAP.test(lifted);
        let said = '';
        for (let press = 0; press < (begun ? 1 : 3) && !OVERLAP.test(said); press++) {
          rev = await evaluate(`${EDITOR}.rev`);
          await key('ArrowDown', 'ArrowDown', 1);
          said = await note();
          // Alt's release ends the run. The page holds the editor read-only until the save lands, so the next
          // press waits for that.
          await wait(`${EDITOR}.rev !== '${rev}' && !${EDITOR}.readOnly`);
        }
        const where = new RegExp(String.raw`^Row \d+, column \d+\.${CLOSED}$`);
        assert.match(said, begun ? where : OVERLAP, 'the overlap is said as it begins, not again');
        assert.equal(await evaluate('document.activeElement?.dataset.blockId'), 'p1', 'focus stays on the block');
        // The landed save takes its Saving… line off the page top in the task the wait above sees, so the block
        // has moved up and the words find their spot on the next frame, before it is painted. Read what is painted.
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        const box = await evaluate(`(() => {
          const note = document.querySelector('${NOTE}');
          const { top, bottom, left, right } = note.getBoundingClientRect();
          // Presses pass through the note, so it takes part in the hit test only while this looks.
          note.style.pointerEvents = 'auto';
          const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
          note.style.pointerEvents = 'none';
          return { top, bottom, left, right, seen: note.contains(hit) };
        })()`);
        assert.equal(box.seen, true, 'nothing paints over the words, not even the inspector sheet');
        const seen = JSON.stringify(box);
        assert.ok(box.top >= 0 && box.bottom <= 844 && box.bottom > box.top, `the words are in view: ${seen}`);
        assert.ok(box.left >= 0 && box.right <= width, `no sideways overflow: ${seen}`);
        assert.equal(await evaluate('document.scrollingElement.scrollWidth <= innerWidth'), true);
        // With the inspector sheet open, the words sit above it: they cover none of its controls (Apply, Delete
        // block and the rest), no other control on the page, and not the focused block (WCAG 2.4.11).
        const covered = await evaluate(`(() => {
          const r = document.querySelector('${NOTE}').getBoundingClientRect();
          const meets = (b) => b.width && b.height && b.left < r.right && r.left < b.right
            && b.top < r.bottom && r.top < b.bottom;
          const sheet = document.querySelector('main > .inspector');
          const canvas = document.querySelector('bp-agility [data-slot=agility-canvas]');
          const controls = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
            .filter((c) => !canvas.contains(c) && !c.contains(canvas) && c !== document.activeElement)
            .filter((c) => c.getAttribute('tabindex') !== '-1')
            // Wide, Compact and View are away until they are asked for.
            .filter((c) => getComputedStyle(c.closest('bp-agility > [data-slot=agility-bar]') ?? c).pointerEvents
              !== 'none');
          return {
            sheet: !!sheet && getComputedStyle(sheet).position === 'sticky',
            controls: controls.filter((c) => meets(c.getBoundingClientRect()))
              .map((c) => c.getAttribute('aria-label') || c.textContent.trim() || c.localName),
            focus: meets(document.activeElement.getBoundingClientRect()),
            rects: [r, document.activeElement.getBoundingClientRect(), sheet?.getBoundingClientRect()]
              .map((b) => b && [Math.round(b.top), Math.round(b.bottom), Math.round(b.left), Math.round(b.right)]),
            focused: document.activeElement.dataset.blockId ?? document.activeElement.localName,
          };
        })()`);
        if (width === 390) assert.equal(covered.sheet, true, 'at 390 the selected block has its bottom sheet open');
        assert.deepEqual(covered.controls, [], 'the words cover no control: not the sheet\'s, not the page\'s');
        assert.equal(covered.focus, false, `the words do not cover the focused block: ${JSON.stringify(covered)}`);
        await shot(`overlap-${width}-${theme}`);

        // Another block selected: the words go, so they never describe a block the author has left.
        await chooseBlock('bp-agility [data-slot=agility-canvas] [data-block-id=h1]');
        await wait(`document.querySelector('${NOTE}').textContent === ''`);
      });
      await t.test(`eight moves at ${width} ${theme}`, async (look) => {
        await openPage(width, frame, theme, longMovePage());
        await moveFocus(look, { evaluate, send, chooseBlock, wait, shot }, `${width}-${theme}`);
      });
    }
  }
});
