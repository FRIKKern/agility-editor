// Unit regression tests for <bp-agility> controller, Seam 4 { ops, rev } acceptance timing, stale-section
// invalidation, deep-snapshotted ops, doc/dataset server-acceptance requirement, readonly lift abort,
// wide-only effective frame consistency, and Seam 5 BarkUI manifest loading.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableFrames, effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { createController } from './controller.js';
import { startServer } from './chrome-harness.mjs';

// Alt+arrows move a block; plain arrows move focus between blocks.
const ALT_RIGHT = { key: 'ArrowRight', altKey: true };

/** @type {import('../model/types.js').Section} */
const TWO_FRAME = {
  type: 'section', id: 's1', _rev: '10',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8, places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
    },
    relations: [],
  },
};
/** @type {import('../model/types.js').Section} */
const SECTION_TWO = { ...TWO_FRAME, id: 's2', _rev: '20' };
/** @type {import('../model/types.js').Section} */
const WIDE_ONLY = { ...TWO_FRAME, layout: { ...TWO_FRAME.layout, frames: { wide: TWO_FRAME.layout.frames.wide } } };

function makeHarness({ frame = 'wide', bound = false } = {}) {
  let curFrame = frame, readOnly = false, isBound = bound;
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  const ctrl = createController({
    getFrame: () => curFrame,
    isReadOnly: () => readOnly,
    requiresAccept: () => isBound,
    onRender: () => {},
    onSyncChrome: () => {},
    onSyncSelection: () => {},
    onFocusSelected: () => {},
    onEmit: (name, detail) => events.push({ name, detail }),
  });
  return {
    ctrl, events,
    setFrame: (f) => { curFrame = f; },
    setReadOnly: (r) => { readOnly = r; },
    setBound: (b) => { isBound = b; },
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('seam 4: standalone move, undo and redo emit { ops, rev } with ifRev after local acceptance', () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);
  ctrl.handleKey(ALT_RIGHT);
  assert.equal(ctrl.undoTitle(), 'Undo Moved Hero');
  ctrl.undo();
  assert.equal(ctrl.redoTitle(), 'Redo Moved Hero');
  ctrl.redo();

  const ops = events.filter((e) => e.name === 'ops').map((e) => e.detail);
  assert.equal(ops.length, 3);
  assert.deepEqual(ops[0], {
    ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17], ifRev: '10' }],
    rev: '11',
  });
  assert.equal(ops[1].rev, '12');
  assert.equal(ops[1].ops[0].ifRev, '11');
  assert.equal(ops[2].rev, '13');
  assert.equal(ctrl.rev, '13');
  ctrl.handleKey({ key: 'ArrowRight', shiftKey: true });
  assert.equal(ctrl.undoTitle(), 'Undo Resized Hero');
  for (const key of [' ', 'ArrowRight', 'Enter']) ctrl.handleKey({ key });
  assert.equal(ctrl.undoTitle(), 'Undo Moved Hero by keyboard');
});

test('seam 4: async acceptance holds bp-agility:ops until resolved and rolls back on rejection', async () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);

  /** @type {(v: any) => void} */ let resolveAccept = () => {};
  ctrl.accept = () => new Promise((res) => { resolveAccept = res; });

  ctrl.handleKey(ALT_RIGHT);
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);
  resolveAccept({ rev: 'srv-42' });
  await flush();

  assert.equal(ctrl.rev, 'srv-42');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);

  ctrl.accept = () => Promise.reject(Object.assign(new Error('stale rev'), { code: 'conflict' }));
  ctrl.undo();
  await flush();

  assert.equal(events.filter((e) => e.name === 'ops').length, 1);
  assert.equal(ctrl.rev, 'srv-42');
  assert.equal(ctrl.canUndo(), true);
  assert.deepEqual(events.filter((e) => e.name === 'error').map((e) => e.detail),
    [{ code: 'conflict', message: 'stale rev' }]);
});

test('doc/dataset-bound editor requires server acceptor instead of fabricating a rev', async () => {
  const { ctrl, events } = makeHarness({ bound: true });
  ctrl.setSection({ ...TWO_FRAME, _rev: 'server-original' });
  ctrl.setSelection(['h1']);

  ctrl.handleKey(ALT_RIGHT);
  assert.equal(ctrl.rev, 'server-original');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 2, 5, 16]);
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);
  assert.equal(events.filter((e) => e.name === 'error')[0].detail.code, 'no-acceptor');

  ctrl.accept = async () => ({ rev: 'server-2' });
  ctrl.handleKey(ALT_RIGHT);
  await flush();
  assert.equal(ctrl.rev, 'server-2');
  assert.equal(events.filter((e) => e.name === 'ops').length, 1);
  assert.equal(events.filter((e) => e.name === 'ops')[0].detail.rev, 'server-2');
});

test('stale async acceptance or rejection after setSection(s2) is ignored', async () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  /** @type {(v: any) => void} */ let resolveEdit = () => {};
  ctrl.accept = () => new Promise((res) => { resolveEdit = res; });
  ctrl.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });

  ctrl.setSection(SECTION_TWO);
  resolveEdit({ rev: 'stale-rev' });
  await flush();
  assert.equal(ctrl.section.id, 's2');
  assert.equal(ctrl.rev, '20');
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);

  /** @type {(e: any) => void} */ let rejectEdit = () => {};
  ctrl.accept = () => new Promise((_, rej) => { rejectEdit = rej; });
  ctrl.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
  ctrl.setSection(TWO_FRAME);
  rejectEdit(new Error('late failure'));
  await flush();
  assert.equal(ctrl.section.id, 's1');
  assert.equal(ctrl.rev, '10');
  assert.equal(events.filter((e) => e.name === 'error').length, 0);
});

test('apply() deep-snapshots ops so caller mutations while pending cannot diverge', async () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  /** @type {(v: any) => void} */ let resolveAccept = () => {};
  /** @type {any[]} */ let submitted = [];
  ctrl.accept = (ops) => { submitted = ops; return new Promise((res) => { resolveAccept = res; }); };

  /** @type {any} */ const op = { op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] };
  ctrl.apply(op);
  op.area[1] = 4;
  op.area[3] = 18;
  submitted[0].area[1] = 5;
  resolveAccept({ rev: '11' });
  await flush();

  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);
  assert.deepEqual(events.filter((e) => e.name === 'ops')[0].detail.ops[0].area, [1, 3, 5, 17]);
});

test('re-entrant setSection during focus or bp-agility:select aborts stale ops emission', async () => {
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  let swapOnFocus = false, swapOnSelect = false;
  /** @type {ReturnType<typeof createController>} */ let ctrl;
  ctrl = createController({
    getFrame: () => 'wide',
    isReadOnly: () => false,
    onRender: () => {},
    onSyncChrome: () => {},
    onSyncSelection: () => {},
    onFocusSelected: () => { if (swapOnFocus) { swapOnFocus = false; ctrl.setSection(SECTION_TWO); } },
    onEmit: (name, detail) => {
      events.push({ name, detail });
      if (name === 'select' && swapOnSelect) { swapOnSelect = false; ctrl.setSection(SECTION_TWO); }
    },
  });

  // Scenario 1: focus listener replaces section to s2 when async edit resolves -> no s1/s2-rev ops emitted.
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);
  /** @type {(v: any) => void} */ let finish = () => {};
  ctrl.accept = () => new Promise((r) => { finish = r; });
  ctrl.handleKey(ALT_RIGHT);
  swapOnFocus = true;
  finish({ rev: 's1-accepted' });
  await flush();
  assert.equal(ctrl.section.id, 's2');
  assert.equal(ctrl.rev, '20');
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);

  // Scenario 2: async undo & redo where bp-agility:select listener replaces section to s2.
  for (const mode of ['undo', 'redo']) {
    events.length = 0;
    ctrl.accept = null;
    ctrl.setSection(TWO_FRAME);
    ctrl.setSelection(['h1']);
    ctrl.handleKey(ALT_RIGHT);
    if (mode === 'redo') ctrl.undo();
    ctrl.setSelection(['img']);
    events.length = 0;
    /** @type {(v: any) => void} */ let settle = () => {};
    ctrl.accept = () => new Promise((r) => { settle = r; });
    if (mode === 'undo') ctrl.undo(); else ctrl.redo();
    swapOnSelect = true;
    settle({ rev: `s1-${mode}` });
    await flush();
    assert.equal(ctrl.section.id, 's2', mode);
    assert.equal(ctrl.rev, '20', mode);
    assert.equal(events.filter((e) => e.name === 'ops').length, 0, `${mode} must not emit stale ops`);
  }
});

test('readonly cancels pending lift, Tab does not bypass dropLift, and wide-only stays consistent', () => {
  const { ctrl, events, setReadOnly } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);
  ctrl.handleKey({ key: ' ' });
  ctrl.handleKey(ALT_RIGHT);
  assert.equal(ctrl.handleKey({ key: 'Tab' }), false);
  assert.deepEqual(ctrl.lifted(), { frame: 'wide', id: 'h1' });

  setReadOnly(true);
  assert.equal(ctrl.cancelLift(), true);
  assert.equal(ctrl.lifted(), null);
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 2, 5, 16]);
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);

  assert.deepEqual(availableFrames(WIDE_ONLY), ['wide']);
  assert.equal(effectiveFrame(WIDE_ONLY, 'compact'), 'wide');
  assert.deepEqual(resolvePlaces(WIDE_ONLY, 'compact').h1.area, [1, 2, 5, 16]);
});

test('a rejected group drop leaves no step, and a retry records the selection at submission', async () => {
  const { ctrl, events } = makeHarness({ bound: true });
  ctrl.setSection(TWO_FRAME);
  const ids = ['h1', 'img'];
  ctrl.select(ids);
  const liftAndDrop = () => {
    for (const key of [' ', 'ArrowLeft', 'ArrowDown', 'Enter']) assert.equal(ctrl.handleKey({ key }), true);
  };

  ctrl.accept = () => Promise.reject(new Error('Move refused'));
  liftAndDrop();
  await flush();
  assert.deepEqual(ctrl.section, TWO_FRAME);
  assert.deepEqual(ctrl.selected, ids);
  assert.equal(ctrl.lifted(), null);
  assert.equal(ctrl.canUndo(), false);
  assert.equal(events.filter((event) => event.name === 'ops').length, 0);

  /** @type {(value: {rev: string}) => void} */ let acceptDrop;
  ctrl.accept = () => new Promise((resolve) => { acceptDrop = resolve; });
  liftAndDrop();
  ctrl.select(['img']);
  assert.deepEqual(ctrl.section, TWO_FRAME);
  assert.equal(ctrl.canUndo(), false);
  acceptDrop({ rev: '11' });
  await flush();
  assert.deepEqual(ctrl.selected, ['img']);
  assert.deepEqual(events.filter((event) => event.name === 'ops').map(({ detail }) => detail), [{
    rev: '11', ops: [
      { op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 1, 5, 15], ifRev: '10' },
      { op: 'place', section: 's1', frame: 'wide', id: 'img', area: [1, 13, 12, 24], ifRev: '10' },
    ],
  }]);
  ctrl.accept = () => ({ rev: '12' });
  assert.equal(ctrl.undo(), true);
  assert.deepEqual(ctrl.selected, ids);
  assert.deepEqual(ctrl.section, TWO_FRAME);
  assert.equal(ctrl.undo(), false);
});

test('seam 5: browser harness serves chrome strictly via @barkpark/barkui paths', async () => {
  const srv = await startServer();
  try {
    const html = await (await fetch(srv.url)).text();
    for (const p of ['/barkui/tokens.css', '/barkui/css/base.css', '/barkui/parts/button/part.css',
      '/barkui/parts/segmented-control/part.css', '/barkui/parts/toolbar/part.css', '/barkui/boot.js']) {
      assert.ok(html.includes(p), `missing ${p}`);
    }
    const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(urls.length > 0 && urls.every((u) => u.startsWith('/barkui/') || u.startsWith('/src/')));
  } finally { await srv.close(); }
});
