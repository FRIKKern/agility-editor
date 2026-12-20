import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openTab, freePort } from '../src/element/chrome-harness.mjs';
import { createM1Page } from '../src/model/m1-page.js';
import { startDevServer } from './dev.mjs';
import { findChrome, startTestChrome, stopOwnedChrome } from './lib/chrome.mjs';

const GRID = '[data-slot=agility-canvas]';
const CANVAS = `bp-agility ${GRID}`;
const LIVE = `main[data-live] ${GRID}`;
const HERO = `${CANVAS} [data-block-id=h1]`;
const GHOST = '[data-slot=agility-ghost]';

function fixture() {
  const section = createM1Page();
  section.blocks = [
    { type: 'heading', id: 'h1', level: 1, heading: 'Welcome' },
    { type: 'paragraph', id: 'p1', text: 'The next row' },
    { type: 'paragraph', id: 'img', text: 'Left column' },
    { type: 'paragraph', id: 'a1', text: 'Right column' },
  ];
  for (const { cols, places } of Object.values(section.layout.frames)) {
    const split = Math.floor(cols / 2) + 1;
    places.h1 = { area: [1, 1, 3, split] };
    places.p1 = { area: [3, split, 5, cols + 1] };
    places.img = { area: [5, 1, 7, split] };
    places.a1 = { area: [5, split, 7, cols + 1] };
  }
  return section;
}

// The heading has the paragraph below it in the other columns, so a move down closes no row: closing would carry the
// heading back up and only move the blocks not chosen (polish window 81). A resize still closes the row it leaves.
const expectedRows = {
  drag: { h1: [3, 5], p1: [3, 5], img: [5, 7], a1: [5, 7] },
  keyboard: { h1: [2, 4], p1: [3, 5], img: [5, 7], a1: [5, 7] },
  resize: { h1: [1, 2], p1: [2, 4], img: [4, 6], a1: [4, 6] },
};

const drawn = (selector) => `[...document.querySelectorAll('${selector} > [data-slot=agility-block]')].map(node => [
  node.dataset.blockId ?? node.querySelector('[data-block]')?.dataset.block, getComputedStyle(node).gridArea,
])`;

test('drag and keyboard move only the moved block, resize closes the row it leaves, and Undo restores the draft', {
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
  const { evaluate, send } = tab;
  const wait = async (condition) => {
    for (const deadline = Date.now() + 15000; !(await evaluate(condition).catch(() => false)); await pause(25)) {
      assert.ok(Date.now() < deadline, condition);
    }
  };
  const open = async (path, ready) => {
    const url = new URL(path, server.url).href;
    assert.equal((await send('Page.navigate', { url })).errorText, undefined);
    await wait(`location.href === ${JSON.stringify(url)} && document.readyState === 'complete' && (${ready})`);
    await evaluate('document.fonts.ready.then(() => true)');
  };
  const api = async (path, init = undefined) => {
    const response = await fetch(new URL(path, server.url), init);
    assert.equal(response.status, 200);
    return response.json();
  };
  const shot = async (name) => {
    const dir = process.env.AGILITY_MOVE_ROWS_EVIDENCE_DIR;
    if (!dir) return;
    await evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))');
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(dir, `${name}.png`), Buffer.from(data, 'base64'));
  };
  const { key } = tab;
  const editor = 'document.querySelector("bp-agility")';
  const settled = (rev) => wait(`!${editor}.readOnly && ${editor}.rev === '${rev}'`);
  const focus = () => evaluate('document.activeElement?.dataset.blockId');

  async function drag(kind, name, before) {
    const node = kind === 'resize' ? `${HERO} [data-resize=s]` : `${HERO} [data-move]`;
    const { x, y, pitch } = await evaluate(`(async () => {
      const { measureGrid } = await import('/src/canvas/pointer.js');
      const box = document.querySelector('${node}').getBoundingClientRect();
      const { grid } = measureGrid(document.querySelector('${CANVAS}'));
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, pitch: grid.pitch };
    })()`);
    const mouse = (type, y, buttons) =>
      send('Input.dispatchMouseEvent', { type, x, y, buttons, button: 'left', clickCount: 1 });
    const target = y + (kind === 'resize' ? -1 : 2) * pitch;
    await mouse('mousePressed', y, 1);
    await mouse('mouseMoved', target, 1);
    assert.ok(await evaluate(`!!document.querySelector('${GHOST}')`), `${name} has a preview`);
    assert.deepEqual(await evaluate(`${editor}.section`), before, `${name} keeps layout fixed during the preview`);
    await shot(`${name}-preview`);
    await mouse('mouseReleased', target, 0);
    assert.equal(await evaluate(`!!document.querySelector('${GHOST}')`), false);
  }

  for (const [width, frame] of [[390, 'compact'], [1280, 'wide']]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    for (const theme of ['light', 'dark']) {
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
      for (const kind of ['drag', 'keyboard', 'resize']) {
        const name = `${width}-${theme}-${kind}`;
        await t.test(name, async () => {
          const section = fixture();
          const { rev } = await api('/api/draft', { method: 'PUT', body: JSON.stringify({ section, fields: [] }) });
          await open('/', `${editor}?.readOnly === false`);
          await evaluate(`${editor}.frame = '${frame}'; ${editor}.focusBlock('h1');
            document.querySelector('${CANVAS}').scrollIntoView({ block: 'start' }); true`);
          const before = await evaluate(`${editor}.section`);
          const canvasBefore = await evaluate(drawn(CANVAS));
          await shot(`${name}-before`);
          if (kind === 'keyboard') {
            // Alt+ArrowDown moves the block; a plain arrow moves focus between blocks.
            await key('ArrowDown', 'ArrowDown', 1);
          } else {
            await drag(kind, name, before);
          }
          await settled(Number(rev) + 1);
          if (kind === 'keyboard') assert.equal(await focus(), 'h1', `${name} keeps focus on the moved block`);
          const after = structuredClone(before);
          for (const [id, [start, end]] of Object.entries(expectedRows[kind])) {
            const area = after.layout.frames[frame].places[id].area;
            area[0] = start;
            area[2] = end;
          }
          assert.deepEqual((await api('/api/draft')).section, after, `${name} lands as planned and preserves columns`);
          const canvasAfter = await evaluate(drawn(CANVAS));
          await shot(`${name}-after`);
          await key('z', 'KeyZ', 2);
          await settled(Number(rev) + 2);
          assert.deepEqual((await api('/api/draft')).section, before, `${name} Undo restores the exact places`);
          assert.deepEqual(await evaluate(drawn(CANVAS)), canvasBefore);
          await shot(`${name}-undo`);
          await key('z', 'KeyZ', 10);
          await settled(Number(rev) + 3);
          assert.deepEqual((await api('/api/draft')).section, after, `${name} Redo reapplies the closed rows`);
          await open(`/live?frame=${frame}`, `!!document.querySelector('${LIVE} [data-block]')`);
          assert.deepEqual(await evaluate(drawn(LIVE)), canvasAfter, `${name} agrees with /live on placement`);
          await shot(`${name}-live`);
        });
      }
    }
  }
});
