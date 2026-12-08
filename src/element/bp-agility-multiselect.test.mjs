import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from './chrome-harness.mjs';

const CANVAS = '[data-slot="agility-canvas"]';
const BLOCK = '[data-slot="agility-block"]';
const GROUP = ['hero', 'figure'];
const CTRL = 2, META = 4, SHIFT = 8;
const SECTION = {
  type: 'section', id: 's',
  blocks: [{ type: 'heading', id: 'hero', label: 'Hero' }, { type: 'figure', id: 'figure', label: 'Figure' },
    { type: 'paragraph', id: 'note', label: 'Note' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
    wide: { cols: 12, ref: true, places: {
      hero: { area: [1, 2, 4, 5] }, figure: { area: [5, 5, 7, 9] }, note: { area: [9, 2, 11, 5] },
    } },
    compact: { cols: 8, places: {
      hero: { area: [1, 1, 4, 5] }, figure: { area: [4, 2, 6, 6] }, note: { area: [6, 3, 8, 7] },
    } },
  } },
};

function signal(/** @type {number} */ pid, /** @type {NodeJS.Signals | 0} */ sig) {
  try { process.kill(pid, sig); return true; } catch (err) {
    if (err.code !== 'ESRCH') throw err;
    return false;
  }
}

async function stopChrome(/** @type {number} */ pid) {
  for (const sig of /** @type {const} */ (['SIGTERM', 'SIGKILL'])) {
    if (!signal(-pid, sig)) signal(pid, sig);
    for (let i = 0; i < 40 && signal(pid, 0); i++) await pause(50);
    if (!signal(pid, 0)) return;
  }
  throw new Error('Chrome did not exit');
}

/** @typedef {Awaited<ReturnType<typeof openTab>>} Tab */

async function mount(/** @type {Tab} */ tab, /** @type {string} */ url) {
  await tab.send('Emulation.setDeviceMetricsOverride',
    { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  const nav = await tab.send('Page.navigate', { url });
  assert.equal(nav.errorText, undefined);
  const loaded = `location.href === ${JSON.stringify(url)} && document.readyState === 'complete'`;
  const deadline = Date.now() + 30000;
  while (!(await tab.evaluate(loaded).catch(() => false))) {
    assert.ok(Date.now() < deadline, 'editor page did not finish loading');
    await pause(50);
  }
  await tab.evaluate(`(() => {
    const el = document.createElement('bp-agility'), commits = [];
    el.section = ${JSON.stringify(SECTION)};
    el.addEventListener('bp-agility:ops', ({ detail }) => commits.push(detail));
    document.querySelector('#mount').append(el);
    window.editor = { el, commits };
  })()`);
}

async function proveGroupMove(/** @type {Tab} */ tab) {
  const snap = () => tab.evaluate(`(() => {
    const { el, commits } = window.editor;
    const blocks = [...el.querySelectorAll('${BLOCK}')];
    const boxes = Object.fromEntries(blocks.map((block) => {
      const { x, y, width, height } = block.getBoundingClientRect();
      return [block.dataset.blockId, { x, y, width, height }];
    }));
    const painted = blocks.filter(block => block.getAttribute('aria-selected') === 'true');
    return { frames: el.section.layout.frames, selection: el.selected, painted: painted.map(b => b.dataset.blockId),
      boxes, commits, rev: el.rev, ghosts: el.querySelectorAll('[data-slot="agility-ghost"]').length };
  })()`);
  const mouse = (type, x, y, modifiers = 0, buttons = 0) => tab.send('Input.dispatchMouseEvent', {
    type, x, y, modifiers, buttons,
    button: type === 'mouseMoved' && !buttons ? 'none' : 'left',
    ...(type === 'mouseMoved' ? {} : { clickCount: 1 }),
  });
  const point = async (id) => {
    const { x, y, width, height } = (await snap()).boxes[id];
    return { x: x + width / 2, y: y + height / 2 };
  };
  const click = async (id, modifiers = 0) => {
    const { x, y } = await point(id);
    await mouse('mouseMoved', x, y, modifiers);
    await mouse('mousePressed', x, y, modifiers, 1);
    await mouse('mouseReleased', x, y, modifiers);
  };
  const assertSelection = async (ids) => {
    const { selection, painted } = await snap();
    assert.deepEqual(selection, ids);
    assert.deepEqual(painted, ids);
  };
  await tab.click('[data-block-id="figure"]');
  await assertSelection(['figure']);
  await click('hero', SHIFT);
  await assertSelection(GROUP);
  await click('note', SHIFT);
  await assertSelection([...GROUP, 'note']);
  await click('note', SHIFT);
  await assertSelection(GROUP);
  await tab.click('[data-block-id="figure"]');
  await assertSelection(['figure']);
  await click('hero', SHIFT);
  await assertSelection(GROUP);

  const before = await snap();
  assert.deepEqual(before.frames, SECTION.layout.frames);
  assert.deepEqual(before.commits, []);
  assert.equal(before.rev, '0');
  const { dx, dy } = await tab.evaluate(`(() => {
    const css = getComputedStyle(document.querySelector('${CANVAS}'));
    return { dx: parseFloat(css.gridTemplateColumns) + parseFloat(css.columnGap),
      dy: parseFloat(css.gridTemplateRows) + parseFloat(css.rowGap) };
  })()`);
  const { x, y } = await point('figure');
  await mouse('mouseMoved', x, y);
  await mouse('mousePressed', x, y, 0, 1);
  await mouse('mouseMoved', x + dx, y + dy, 0, 1);
  const preview = await snap();
  assert.deepEqual(preview, { ...before, ghosts: GROUP.length }, 'both blocks preview before any write');
  await mouse('mouseReleased', x + dx, y + dy);

  const assertCommit = (state, rev, rows, cols) => {
    const expected = structuredClone(SECTION.layout.frames);
    for (const id of GROUP) {
      expected.wide.places[id].area = expected.wide.places[id].area.map((edge, i) => edge + (i % 2 ? cols : rows));
    }
    assert.deepEqual(state.frames, expected);
    assert.deepEqual(state.selection, GROUP);
    assert.deepEqual(state.painted, GROUP);
    assert.equal(state.ghosts, 0);
    assert.equal(state.rev, String(rev));
    assert.equal(state.commits.length, rev);
    const last = state.commits.at(-1);
    assert.equal(last.rev, String(rev));
    assert.deepEqual(last.ops.map(({ id }) => id).sort(), [...GROUP].sort());
    for (const { op, section, frame, area, id, ifRev } of last.ops) {
      assert.deepEqual({ op, section, frame, area, ifRev }, {
        op: 'place', section: 's', frame: 'wide', area: expected.wide.places[id].area, ifRev: String(rev - 1),
      });
    }
    const near = (actual, target, label) => assert.ok(Math.abs(actual - target) <= 1 / 32, `${label}: ${actual}`);
    for (const id of GROUP) {
      const home = before.boxes[id], moved = state.boxes[id];
      near(moved.x - home.x, cols * dx, `${id} horizontal translation`);
      near(moved.y - home.y, rows * dy, `${id} vertical translation`);
      near(moved.width, home.width, `${id} width`);
      near(moved.height, home.height, `${id} height`);
    }
    assert.deepEqual(state.boxes.note, before.boxes.note);
  };
  assertCommit(await snap(), 1, 1, 1);
  await tab.key('ArrowRight');
  assertCommit(await snap(), 2, 1, 2);

  for (const [modifier, rev, rows, cols] of [[META, 3, 1, 1], [CTRL, 4, 0, 0],
    [META | SHIFT, 5, 1, 1], [CTRL | SHIFT, 6, 1, 2]]) {
    const key = { key: modifier & SHIFT ? 'Z' : 'z', code: 'KeyZ', modifiers: modifier };
    await tab.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key });
    await tab.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    assertCommit(await snap(), rev, rows, cols);
  }
}

test('M2 multi-select, pointer drag and Arrow nudge each move the group with atomic Undo and Redo',
  { skip: findChrome() ? false : 'no Chrome found (set CHROME)' }, async () => {
    const port = 29500 + (process.pid % 1000);
    assert.equal(await chromeUp(port), false, `CDP port ${port} is already in use`);
    const dir = profileDir(port);
    mkdirSync(dir);
    let pid, server, tab;
    try {
      server = await startServer();
      pid = await startChrome(port);
      assert.ok(pid, 'Chrome started with a process ID');
      tab = await openTab(port);
      await mount(tab, server.url);
      await proveGroupMove(tab);
    } finally {
      try { await tab?.close(); } finally {
        try { if (pid) await stopChrome(pid); } finally {
          try { await server?.close(); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); }
        }
      }
    }
  });
