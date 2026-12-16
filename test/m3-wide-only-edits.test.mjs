// M3 "Derived frames ship at the default the M0 number chose", edited through the editor's own controller on a
// section that stores only its wide frame. In Compact, a key move, a resize, a drop, + Block and Pin frame pin the
// compact frame the section implies from the M0 suggestion; wide and its focal points stay as they were; Undo leaves
// the section wide-only again, Redo stores the frame again, and a save and reload keep whichever it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolvePlaces } from '../src/canvas/grid.js';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { areaOf, dropOp } from '../src/core/gesture/drop.js';
import { placeOpFor } from '../src/core/keys/lift.js';
import { createController } from '../src/element/controller.js';
import { initCompactFrame } from '../src/geometry/compact-policy.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';

/** @typedef {import('../src/model/types.js').Section} Section */

/** The starting page, storing only its wide frame. */
function wideOnly() {
  const section = createM1Page();
  delete section.layout.frames.compact;
  return section;
}

/** The compact places the M0 default pins for the starting page. */
const M0 = initCompactFrame(wideOnly()).section.layout.frames.compact.places;
const WIDE = wideOnly().layout.frames.wide;

/** The editor's own controller on `section`, drawing the frame `view.frame`. @param {Section} section */
function editor(section, frame = 'compact') {
  const view = { frame };
  const ctrl = createController({
    getFrame: () => view.frame, isReadOnly: () => false, onRender: () => {}, onSyncChrome: () => {},
    onSyncSelection: () => {}, onFocusSelected: () => {}, onEmit: () => {},
  });
  ctrl.setSection(section);
  return { ctrl, view };
}

/** Undo gives back the wide-only page exactly, Redo the edited one, and the step holds through a save and reload. */
function assertUndoable(/** @type {ReturnType<typeof createController>} */ ctrl, /** @type {string} */ what) {
  const edited = ctrl.section;
  assert.deepEqual(validateSection(edited), [], what);
  assert.deepEqual(edited.layout.frames.wide, WIDE, `${what}: wide and its focal points are untouched`);
  assert.deepEqual(editor(JSON.parse(JSON.stringify(edited))).ctrl.section, edited, `${what}: save and reload`);
  assert.ok(ctrl.undo(), what);
  assert.deepEqual(ctrl.section, wideOnly(), `${what}: Undo`);
  assert.equal(Object.hasOwn(ctrl.section.layout.frames, 'compact'), false, `${what}: no compact frame is stored`);
  const reloaded = editor(JSON.parse(JSON.stringify(ctrl.section))).ctrl.section;
  assert.deepEqual(resolvePlaces(reloaded, 'compact'), M0, `${what}: reloaded, it draws the M0 frame again`);
  assert.ok(ctrl.redo(), what);
  assert.deepEqual(ctrl.section, edited, `${what}: Redo`);
}

test('a key move in Compact pins the M0 frame with only that box moved', () => {
  const { ctrl } = editor(wideOnly());
  assert.equal(ctrl.activeFrame(), 'compact');
  assert.deepEqual(ctrl.availableFrames(), ['wide', 'compact']);
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'p1' }, { key: 'ArrowDown' }, resolvePlaces);
  assert.deepEqual(op?.derived, M0, 'the op carries the M0 places');
  assert.ok(op && ctrl.apply(op, 'Move'));
  assert.deepEqual(ctrl.section.layout.frames.compact, { cols: 8, places: { ...M0, p1: { area: [5, 1, 8, 9] } } });
  assertUndoable(ctrl, 'key move');
});

test('a key resize and a drop in Compact pin the frame; the picture keeps its wide focal point', () => {
  const resize = editor(wideOnly()).ctrl;
  const op = placeOpFor(resize.section, { frame: 'compact', id: 'img' }, { key: 'ArrowLeft', shiftKey: true },
    resolvePlaces);
  assert.ok(op && resize.apply(op, 'Resize'));
  assert.deepEqual(resize.section.layout.frames.compact.places,
    { ...M0, img: { area: [7, 1, 11, 8], focal: [0.5, 0.4] } });
  assertUndoable(resize, 'resize');

  // A drop: the press reads the block's derived box, and the op carries the derived boxes.
  const drop = editor(wideOnly()).ctrl;
  const derived = resolvePlaces(drop.section, 'compact');
  const orig = areaOf(drop.section, 'compact', 'a1', derived);
  assert.deepEqual(orig, M0.a1.area);
  const dropped = dropOp({ sid: drop.section.id, frame: 'compact', id: 'a1', orig, target: [1, 1, 3, 5], derived });
  assert.ok(dropped && drop.apply(dropped, 'Move'));
  assert.deepEqual(drop.section.layout.frames.compact.places, { ...M0, a1: { area: [1, 1, 3, 5] } });
  assertUndoable(drop, 'drop');
});

test('+ Block in Compact pins the M0 frame and stacks the new block under it', () => {
  const { ctrl } = editor(wideOnly());
  const insertion = instantiateTemplate('paragraph', { section: ctrl.section, doc: {}, schema: { fields: [] } },
    { frame: 'compact' });
  const ops = insertionOps(ctrl.section, insertion);
  assert.deepEqual(ops.find((op) => op.op === 'place' && op.frame === 'compact')?.derived, M0);
  assert.ok(ctrl.apply(ops, insertion.label));
  const [id] = insertion.blockIds;
  const { places } = ctrl.section.layout.frames.compact;
  assert.deepEqual(Object.fromEntries(Object.entries(places).filter(([key]) => key !== id)), M0);
  assert.equal(places[id].area[0], 13, 'the new block starts under the last M0 box');
  // Wide gets the new block's own place; every wide place already there stays.
  const { wide } = ctrl.section.layout.frames;
  for (const [key, place] of Object.entries(WIDE.places)) assert.deepEqual(wide.places[key], place, key);
  assert.ok(ctrl.undo());
  assert.deepEqual(ctrl.section, wideOnly(), 'Undo takes the block and the stored frame out');

  // A section with no wide frame implies nothing: + Block into wide is refused there.
  const narrow = createM1Page();
  delete narrow.layout.frames.wide;
  narrow.layout.frames.compact.ref = true;
  assert.deepEqual(validateSection(narrow), []);
  assert.throws(() => instantiateTemplate('hero', { section: narrow, doc: {}, schema: { fields: [] } },
    { frame: 'wide' }), (e) => e.name === 'OpRefused' && e.code === 'frame');
});

test('Pin frame, pinning again and Reset in Compact, each undone back to the wide-only page', () => {
  const { ctrl } = editor(wideOnly());
  const pin = { by: 'owner', reason: 'Pin frame' };
  const pinOp = () => ({ op: 'pin-frame', section: ctrl.section.id, frame: 'compact', pin,
    places: structuredClone(resolvePlaces(ctrl.section, 'compact')) });
  assert.ok(ctrl.apply(pinOp(), 'Pin frame'));
  const pinned = ctrl.section;
  assert.deepEqual(pinned.layout.frames.compact, { cols: 8, pin, places: M0 });
  ctrl.apply(pinOp(), 'Pin frame');
  assert.deepEqual(ctrl.section, pinned, 'pinning again changes nothing');
  assert.ok(ctrl.apply({ op: 'pin-frame', section: ctrl.section.id, frame: 'compact', pin: null }, 'Reset'));
  assert.deepEqual(ctrl.section.layout.frames.compact, { cols: 8 });
  assert.deepEqual(resolvePlaces(ctrl.section, 'compact'), M0, 'Reset draws the M0 frame again');
  while (ctrl.undo());
  assert.deepEqual(ctrl.section, wideOnly());
});

test('across frame switches the implied frame follows wide; once pinned it holds; wide edits never store it', () => {
  const { ctrl, view } = editor(wideOnly(), 'wide');
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'a1', area: [1, 14, 3, 20] }, 'Move'));
  assert.equal(Object.hasOwn(ctrl.section.layout.frames, 'compact'), false, 'a wide edit stores no compact frame');
  view.frame = 'compact';
  assert.equal(ctrl.activeFrame(), 'compact');
  const followed = resolvePlaces(ctrl.section, 'compact');
  assert.deepEqual(followed.a1, { area: [4, 1, 6, 9] }, 'a1 now shares h1\'s band, so it reads second');
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'h1' }, { key: 'ArrowDown' }, resolvePlaces);
  assert.ok(op && ctrl.apply(op, 'Move'));
  const pinned = structuredClone(ctrl.section.layout.frames.compact);
  view.frame = 'wide';
  assert.equal(ctrl.activeFrame(), 'wide');
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'a1', area: [8, 2, 10, 8] }, 'Move back'));
  assert.deepEqual(ctrl.section.layout.frames.compact, pinned, 'the pinned compact frame holds');
  assert.deepEqual(ctrl.section.layout.frames.wide, WIDE);
  for (let k = 0; k < 3; k++) assert.ok(ctrl.undo());
  assert.deepEqual(ctrl.section, wideOnly());
});
