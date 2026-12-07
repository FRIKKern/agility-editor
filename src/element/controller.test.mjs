// Unit regression tests for <bp-agility> controller, Seam 4 { ops, rev } acceptance timing, readonly lift
// cancellation, wide-only effective frame consistency, and Seam 5 BarkUI manifest loading.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableFrames, effectiveFrame, resolvePlaces } from '../canvas/grid.js';
import { createController } from './controller.js';
import { startServer } from './chrome-harness.mjs';

/** @type {import('../model/types.js').Section} */
const TWO_FRAME = {
  type: 'section',
  id: 's1',
  _rev: '10',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8, places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
    },
    relations: [],
  },
};

/** @type {import('../model/types.js').Section} */
const WIDE_ONLY = {
  ...TWO_FRAME,
  layout: { ...TWO_FRAME.layout, frames: { wide: TWO_FRAME.layout.frames.wide } },
};

function makeHarness(initialFrame = 'wide') {
  let frame = initialFrame, readOnly = false;
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  const ctrl = createController({
    getFrame: () => frame,
    isReadOnly: () => readOnly,
    onRender: () => {},
    onSyncChrome: () => {},
    onSyncSelection: () => {},
    onFocusSelected: () => {},
    onEmit: (name, detail) => events.push({ name, detail }),
  });
  return { ctrl, events, setFrame: (f) => { frame = f; }, setReadOnly: (r) => { readOnly = r; } };
}

test('seam 4: move, undo and redo emit { ops, rev } with ifRev after local acceptance', () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  assert.equal(ctrl.rev, '10');
  ctrl.setSelection(['h1']);
  ctrl.handleKey({ key: 'ArrowRight' });
  ctrl.undo();
  ctrl.redo();

  const opsEvents = events.filter((e) => e.name === 'ops').map((e) => e.detail);
  assert.equal(opsEvents.length, 3);
  assert.deepEqual(opsEvents[0], {
    ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17], ifRev: '10' }],
    rev: '11',
  });
  assert.equal(opsEvents[1].rev, '12');
  assert.equal(opsEvents[1].ops[0].ifRev, '11');
  assert.deepEqual(opsEvents[1].ops[0].area, [1, 2, 5, 16]);
  assert.equal(opsEvents[2].rev, '13');
  assert.equal(opsEvents[2].ops[0].ifRev, '12');
  assert.deepEqual(opsEvents[2].ops[0].area, [1, 3, 5, 17]);
  assert.equal(ctrl.rev, '13');
});

test('seam 4: async acceptance holds bp-agility:ops until resolved and rolls back on rejection', async () => {
  const { ctrl, events } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);

  /** @type {(v: any) => void} */ let resolveAccept = () => {};
  ctrl.accept = () => new Promise((res) => { resolveAccept = res; });

  ctrl.handleKey({ key: 'ArrowRight' });
  assert.equal(events.filter((e) => e.name === 'ops').length, 0, 'must not emit before acceptance');
  assert.equal(ctrl.rev, '10');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 2, 5, 16]);

  resolveAccept({ rev: 'srv-42' });
  await Promise.resolve();
  await Promise.resolve();

  const ops = events.filter((e) => e.name === 'ops');
  assert.equal(ops.length, 1);
  assert.equal(ops[0].detail.rev, 'srv-42');
  assert.equal(ctrl.rev, 'srv-42');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);
  assert.equal(ctrl.canUndo(), true);

  // Rejected undo must not emit bp-agility:ops and must restore the undo stack intact.
  ctrl.accept = () => Promise.reject(Object.assign(new Error('stale rev'), { code: 'conflict' }));
  ctrl.undo();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(events.filter((e) => e.name === 'ops').length, 1);
  assert.equal(ctrl.rev, 'srv-42');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);
  assert.equal(ctrl.canUndo(), true);
  assert.deepEqual(events.filter((e) => e.name === 'error').map((e) => e.detail),
    [{ code: 'conflict', message: 'stale rev' }]);
});

test('readonly cancels a pending keyboard lift without emitting ops or recording history', () => {
  const { ctrl, events, setReadOnly } = makeHarness();
  ctrl.setSection(TWO_FRAME);
  ctrl.setSelection(['h1']);
  ctrl.handleKey({ key: ' ' });
  ctrl.handleKey({ key: 'ArrowRight' });
  assert.deepEqual(ctrl.lifted(), { frame: 'wide', id: 'h1' });

  setReadOnly(true);
  assert.equal(ctrl.cancelLift(), true);
  assert.equal(ctrl.lifted(), null);
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 2, 5, 16]);
  assert.equal(ctrl.canUndo(), false);
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);
});

test('wide-only section resolves effectiveFrame, places and edits consistently on wide', () => {
  assert.deepEqual(availableFrames(WIDE_ONLY), ['wide']);
  assert.equal(effectiveFrame(WIDE_ONLY, 'compact'), 'wide');
  assert.deepEqual(resolvePlaces(WIDE_ONLY, 'compact').h1.area, [1, 2, 5, 16]);

  const { ctrl, events } = makeHarness('compact');
  ctrl.setSection(WIDE_ONLY);
  assert.equal(ctrl.activeFrame(), 'wide');
  ctrl.setSelection(['h1']);
  ctrl.handleKey({ key: 'ArrowRight' });

  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);
  assert.equal(events.filter((e) => e.name === 'ops')[0].detail.ops[0].frame, 'wide');
});

test('seam 5: browser harness serves chrome strictly via @barkpark/barkui paths', async () => {
  const srv = await startServer();
  try {
    const html = await (await fetch(srv.url)).text();
    assert.ok(html.includes('/barkui/tokens.css'));
    assert.ok(html.includes('/barkui/css/base.css'));
    assert.ok(html.includes('/barkui/parts/button/part.css'));
    assert.ok(html.includes('/barkui/parts/segmented-control/part.css'));
    assert.ok(html.includes('/barkui/parts/toolbar/part.css'));
    assert.ok(html.includes('/barkui/boot.js'));
    const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(urls.length > 0 && urls.every((u) => u.startsWith('/barkui/') || u.startsWith('/src/')),
      `unexpected harness asset URL: ${urls.join(', ')}`);
  } finally {
    await srv.close();
  }
});
