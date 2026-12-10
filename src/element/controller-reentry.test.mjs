// Unit re-entrancy regressions for the <bp-agility> controller: a nested deferred request started by a host
// listener during a synchronous settlement keeps its own pending token (forward, undo and redo), nested
// settlements emit { ops, rev } in submission order, and readonly turned on by a bp-agility:ops listener while
// dropLift() commits stops the outer apply/undo/redo.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createController } from './controller.js';

// Alt+arrows move a block; plain arrows move focus between blocks.
const ALT_RIGHT = { key: 'ArrowRight', altKey: true };
const tap = (ctrl, ev) => {
  ctrl.handleKey(ev);
  ctrl.releaseKey({ key: ev.shiftKey ? 'Shift' : 'Alt' });
};

/** @typedef {import('../ops/place.js').ArrangeOp} ArrangeOp */

/** @type {import('../model/types.js').Section} */
const SECTION = {
  type: 'section', id: 's1', _rev: '0',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } } },
    relations: [],
  },
};
/** @type {ArrangeOp} */ const H1_OP = { op: 'place', frame: 'wide', id: 'h1', area: [1, 4, 5, 18] };
/** @type {ArrangeOp} */ const IMG_OP = { op: 'place', frame: 'wide', id: 'img', area: [1, 13, 12, 24] };
/** @type {ArrangeOp} */ const H1_OP_3 = { op: 'place', frame: 'wide', id: 'h1', area: [1, 5, 5, 19] };

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A controller whose host hooks can be swapped per step to re-enter the controller synchronously. */
function makeReentrant() {
  /** @type {{ name: string, detail: any }[]} */ const events = [];
  const state = {
    readOnly: false,
    /** @type {null | (() => void)} */ onRender: null,
    /** @type {null | ((name: string, detail: any) => void)} */ onEmit: null,
  };
  const ctrl = createController({
    getFrame: () => 'wide',
    isReadOnly: () => state.readOnly,
    onRender: () => { const h = state.onRender; state.onRender = null; h?.(); },
    onSyncChrome: () => {},
    onSyncSelection: () => {},
    onFocusSelected: () => {},
    onEmit: (name, detail) => { events.push({ name, detail }); state.onEmit?.(name, detail); },
  });
  ctrl.setSection(SECTION);
  ctrl.setSelection(['h1']);
  return { ctrl, events, state };
}

const outerCall = (/** @type {any} */ ctrl, /** @type {string} */ mode, /** @type {ArrangeOp} */ op) =>
  (mode === 'apply' ? ctrl.apply(op) : mode === 'undo' ? ctrl.undo() : ctrl.redo());

test('outer sync settlement cannot clear a nested deferred request\'s pending token (apply/undo/redo)', async () => {
  for (const mode of ['apply', 'undo', 'redo']) {
    const { ctrl, events, state } = makeReentrant();
    if (mode !== 'apply') tap(ctrl, ALT_RIGHT);
    if (mode === 'redo') ctrl.undo();
    events.length = 0;

    /** @type {(v: any) => void} */ let finish = () => {};
    /** @type {boolean | null} */ let nested = null;
    state.onRender = () => {
      ctrl.accept = () => new Promise((r) => { finish = r; });
      nested = ctrl.apply(IMG_OP);
    };
    const outer = outerCall(ctrl, mode, H1_OP);
    const revBefore = ctrl.rev;

    assert.equal(outer, true, mode);
    assert.equal(nested, true, `${mode}: nested apply starts once the outer request settled`);
    assert.equal(ctrl.canUndo(), false, `${mode}: nested request still pending`);
    assert.equal(ctrl.apply(H1_OP_3), false, `${mode}: third apply must not run concurrently`);
    assert.equal(ctrl.undo(), false, `${mode}: undo must not run concurrently`);
    assert.equal(ctrl.redo(), false, `${mode}: redo must not run concurrently`);

    finish({ rev: 'nested-accepted' });
    await flush();
    const ops = events.filter((e) => e.name === 'ops').map((e) => e.detail);
    assert.equal(ops.length, 2, mode);
    assert.equal(ops[1].ops[0].ifRev, revBefore, mode);
    assert.equal(ctrl.rev, 'nested-accepted', mode);
    assert.deepEqual(ctrl.section.layout.frames.wide.places.img.area, [1, 13, 12, 24], mode);
  }
});

test('a request settling synchronously inside an outer settlement emits its ops after the outer batch', () => {
  const { ctrl, events, state } = makeReentrant();
  /** @type {boolean | null} */ let nested = null;
  state.onRender = () => { nested = ctrl.apply(IMG_OP); };
  assert.equal(ctrl.apply(H1_OP), true);
  assert.equal(nested, true);
  const ops = events.filter((e) => e.name === 'ops').map((e) => e.detail);
  assert.deepEqual(ops.map((o) => [o.ops[0].id, o.ops[0].ifRev, o.rev]), [['h1', '0', '1'], ['img', '1', '2']]);
  assert.equal(ctrl.rev, '2');
});

test('readonly set by a bp-agility:ops listener during dropLift stops the outer apply/undo/redo', () => {
  for (const mode of ['apply', 'undo', 'redo']) {
    const { ctrl, events, state } = makeReentrant();
    tap(ctrl, ALT_RIGHT);
    ctrl.handleKey({ key: ' ' });
    tap(ctrl, ALT_RIGHT);
    events.length = 0;
    state.onEmit = (name) => { if (name === 'ops') { state.onEmit = null; state.readOnly = true; } };

    const res = outerCall(ctrl, mode, IMG_OP);
    assert.equal(res, false, `${mode} must refuse once readonly`);
    assert.equal(events.filter((e) => e.name === 'ops').length, 1, `${mode}: only the lift drop commits`);
    assert.equal(ctrl.rev, '2', mode);
    assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 4, 5, 18], mode);
    assert.deepEqual(ctrl.section.layout.frames.wide.places.img.area, [1, 14, 12, 25], mode);
    assert.equal(ctrl.lifted(), null, mode);
    const errors = events.filter((e) => e.name === 'error').map((e) => e.detail.code);
    assert.deepEqual(errors, mode === 'apply' ? ['readonly'] : [], mode);
  }
});

test('rebind invalidates pending apply and restores history for aborted pending undo', async () => {
  const { ctrl, events } = makeReentrant();
  tap(ctrl, ALT_RIGHT);
  events.length = 0;

  /** @type {(v: any) => void} */ let finishUndo = () => {};
  ctrl.accept = () => new Promise((r) => { finishUndo = r; });
  assert.equal(ctrl.undo(), true);
  assert.equal(ctrl.canUndo(), false);

  ctrl.rebind();
  assert.equal(ctrl.canUndo(), true, 'aborted undo must restore its history entry');
  finishUndo({ rev: 'stale-old-doc-rev' });
  await flush();

  assert.equal(ctrl.rev, '1');
  assert.deepEqual(ctrl.section.layout.frames.wide.places.h1.area, [1, 3, 5, 17]);
  assert.equal(events.filter((e) => e.name === 'ops').length, 0);
});

test('rejected deferred undo preserves selection made while pending', async () => {
  const { ctrl, events } = makeReentrant();
  tap(ctrl, ALT_RIGHT);
  events.length = 0;

  /** @type {(e: any) => void} */ let fail = () => {};
  ctrl.accept = () => new Promise((_, rej) => { fail = rej; });
  assert.equal(ctrl.undo(), true);
  ctrl.setSelection(['img']);
  fail(new Error('conflict'));
  await flush();

  assert.deepEqual(ctrl.selected, ['img']);
  assert.equal(ctrl.canUndo(), true);
  assert.deepEqual(events.filter((e) => e.name === 'error').map((e) => e.detail.code), ['rejected']);
});
