import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { ONLY_BLOCK } from '../src/ops/remove-block.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const GRID = '[data-slot=agility-canvas]';
const CANVAS = `bp-agility ${GRID}`;
const LIVE = `main[data-live] ${GRID}`;
const NOTE = '[data-slot=agility-block-inspector] [id^=agility-delete-note-]';
// The canvas's own padding and border sit above its first row; a stranded row is a whole row height more.
const LEAD = 12;

// Each block's grid area and how far its top sits below the top of the grid.
const blocks = (selector) => `(() => {
  const grid = document.querySelector(${JSON.stringify(selector)});
  const top = grid.getBoundingClientRect().top;
  return [...grid.querySelectorAll(':scope > [data-slot=agility-block]')].map((node) => ({
    id: node.dataset.blockId ?? node.querySelector('[data-block]')?.dataset.block ?? null,
    area: getComputedStyle(node).gridArea, lead: Math.round(node.getBoundingClientRect().top - top) }));
})()`;

test('deleting the blocks above the last one leaves no rows the live page does not show, and Undo puts them back',
  { skip: !findChrome(), timeout: 180000 }, async (t) => {
    const server = await startDevServer(0);
    const port = await freePort();
    let pid, tab;
    t.after(async () => {
      try { await tab?.close(); } finally {
        try { await stopOwnedChrome(port, pid); } finally { await server.close(); }
      }
    });
    pid = await startTestChrome(t, port);
    tab = await openTab(port);
    const { evaluate, send, key } = tab;
    const api = (path, init) => fetch(new URL(path, server.url), init).then((res) => res.json());
    const open = async (path, ready) => {
      const url = new URL(path, server.url).href;
      assert.equal((await send('Page.navigate', { url })).errorText, undefined);
      for (const deadline = Date.now() + 15000; ;) {
        const done = await evaluate(`location.href === ${JSON.stringify(url)}
          && document.readyState === 'complete' && (${ready})`).catch(() => false);
        if (done) return evaluate('document.fonts.ready.then(() => true)');
        assert.ok(Date.now() < deadline, `${path} did not load`);
        await pause(50);
      }
    };
    const wait = async (condition) => {
      for (const deadline = Date.now() + 15000; !(await evaluate(condition)); await pause(25))
        assert.ok(Date.now() < deadline, condition);
    };
    const theme = (value) => send('Emulation.setEmulatedMedia',
      { features: [{ name: 'prefers-color-scheme', value }] });
    const shots = async (name, at = CANVAS, block = 'start') => {
      const dir = process.env.AGILITY_EVIDENCE_DIR;
      if (!dir) return;
      await evaluate(`document.querySelector(${JSON.stringify(at)}).scrollIntoView({ block: '${block}' })`);
      for (const scheme of ['light', 'dark']) {
        await theme(scheme);
        await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
        const { data } = await send('Page.captureScreenshot', { format: 'png' });
        await writeFile(join(dir, `${name}-${scheme}.png`), Buffer.from(data, 'base64'));
      }
      await theme('light');
    };
    const editor = async (frame) => {
      await open('/', "document.querySelector('bp-agility')?.readOnly === false");
      await evaluate(`window.editor = document.querySelector('bp-agility'); editor.frame = '${frame}'`);
    };
    const settled = (rev) => wait(`!editor.readOnly && editor.rev === '${rev}'`);
    const focus = () => evaluate('document.activeElement?.dataset.blockId ?? null');
    const status = () => evaluate("document.querySelector('[data-slot=agility-status]')?.textContent");
    const press = async (shortcut) => {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...shortcut });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...shortcut });
    };
    const undo = () => press({ key: 'z', code: 'KeyZ', modifiers: 2 });
    const live = (path) => open(path, `!!document.querySelector('${LIVE} [data-block]')`);
    const placed = (list) => list.map(({ id, area }) => [id, area]);

    for (const [width, height, frame] of [[390, 844, 'compact'], [1280, 800, 'wide']]) {
      const at = `${width}-${frame}`;
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await theme('light');
      const { section, rev } = await api('/api/reset', { method: 'POST' });
      await editor(frame);
      await shots(`01-${at}-before`);
      let next = Number(rev);
      // Delete the blocks above the action; focus moves to the block that took the deleted one's place.
      for (const [id, after] of [['h1', 'p1'], ['p1', 'img'], ['img', 'a1']]) {
        await evaluate(`editor.focusBlock(${JSON.stringify(id)})`);
        await key('Delete');
        await settled(++next);
        assert.equal(await focus(), after, `${at}: focus after deleting ${id}`);
        if (id === 'h1') await shots(`02a-${at}-after-first-delete`);
      }
      const [action] = await evaluate(blocks(CANVAS));
      assert.equal(action.id, 'a1');
      assert.ok(action.lead <= LEAD, `${at}: the last block sits ${action.lead}px down the canvas`);
      await shots(`02-${at}-after-delete`);

      for (let step = 0; step < 3; step++) {
        await undo();
        await settled(++next);
      }
      assert.deepEqual((await api('/api/draft')).section, section, `${at}: Undo restores every place`);
      assert.equal(await focus(), 'h1');
      await shots(`03-${at}-after-undo`);

      for (const id of ['h1', 'p1', 'img']) {
        await evaluate(`editor.focusBlock(${JSON.stringify(id)})`);
        await key('Delete');
        await settled(++next);
      }
      const canvas = await evaluate(blocks(CANVAS));
      await live(`/live?frame=${frame}`);
      const page = await evaluate(blocks(LIVE));
      assert.deepEqual(placed(page), placed(canvas), `${at}: the canvas and /live place the block alike`);
      assert.ok(page[0].lead <= LEAD, `${at}: /live starts at the top`);
      await shots(`04-${at}-live`, LIVE);

      // The stored draft carries the closed rows, so a reload draws the same canvas.
      await editor(frame);
      assert.deepEqual(await evaluate(blocks(CANVAS)), canvas, `${at}: a reload draws the same canvas`);

      // Empty state: the last block stays, and the inspector says why.
      await evaluate("editor.focusBlock('a1')");
      await key('Backspace');
      assert.equal(await status(), ONLY_BLOCK);
      assert.equal(await focus(), 'a1');
      assert.equal(await evaluate(`document.querySelector('${NOTE}').textContent`), ONLY_BLOCK);
      assert.equal((await api('/api/draft')).rev, String(next));
      await shots(`05-${at}-only-block`);
    }

    // A refused delete leaves every row where it was, and its reason shows under the Delete button.
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    const start = await api('/api/reset', { method: 'POST' });
    start.section.blocks[1].binding = { field: 'intro' };
    const fields = [{ name: 'intro', title: 'Intro', type: 'string' }];
    const bound = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section: start.section, fields }) });
    await editor('wide');
    await evaluate("editor.focusBlock('p1')");
    const before = await evaluate(blocks(CANVAS));
    await key('Delete');
    const refusal = 'Unbind the block from its field before deleting it.';
    assert.equal(await status(), refusal);
    assert.equal(await evaluate(`document.querySelector('${NOTE}').textContent`), refusal);
    assert.deepEqual(await evaluate(blocks(CANVAS)), before);
    assert.equal((await api('/api/draft')).rev, bound.rev);
    await shots('06-1280-wide-refused', NOTE, 'end');
  });
