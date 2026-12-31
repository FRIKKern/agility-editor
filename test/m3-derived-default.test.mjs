// M3 "Derived frames ship at the default the M0 number chose", proved without a browser. Both kill-test scores (56.7
// and 59.9) choose pin-suggestion (docs/SEAMS.md seam 1 rule 3): a new compact frame starts pinned from the wide
// reading-order suggestion and the author edits it. The editor has one suggestion, compactSuggestion in
// src/geometry/compact-policy.js: the canvas, the live page, the agent snapshot and the stress preflight draw a derived
// frame with it, and every edit that pins a derived frame (a key move, + Block, Pin frame) writes it, so the frame
// the author ends up with is the one initCompactFrame starts. It holds through frame switches, Undo, Redo and a save
// and reload through the editor's own controller.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas, resolvePlaces } from '../src/canvas/grid.js';
import { insertionOps } from '../src/chrome/palette-insertion.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { placeOpFor } from '../src/core/keys/lift.js';
import { buildWebSnapshot } from '../src/core/web-snapshot.js';
import { createController } from '../src/element/controller.js';
import {
  chooseCompactMode, compactSuggestion, initCompactFrame, M0_DEFAULT_POLICY,
} from '../src/geometry/compact-policy.js';
import { suggestCompact } from '../src/geometry/derive.js';
import { runStressSuite } from '../src/geometry/stress.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;

/** @typedef {import('../src/model/types.js').Section} Section */
/** @typedef {import('../src/model/types.js').Place} Place */

/** The starting page with its compact frame derived from wide. */
function derivedCompact() {
  const section = createM1Page();
  section.layout.frames.compact = { cols: M0_DEFAULT_POLICY.compactCols };
  return section;
}

/** The compact frame the M0 default starts for `section`: pinned from the suggestion. @param {Section} section */
function m0Frame(section) {
  const { section: started, mode } = initCompactFrame(section);
  assert.equal(mode, 'pin-suggestion');
  return started.layout.frames.compact;
}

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

/** Each block's painted grid row and column on the canvas in `frame`. @param {Section} section @param {string} frame */
function painted(section, frame) {
  const canvas = document.createElement('section');
  renderCanvas(canvas, section, frame, { selected: [], lifted: null });
  return Object.fromEntries(section.blocks.map(({ id }) => {
    const node = /** @type {HTMLElement | null} */ (
      [...canvas.querySelectorAll('[data-block-id]')].find((n) => n.getAttribute('data-block-id') === id) ?? null);
    return [id, node ? `${node.style.gridRow} | ${node.style.gridColumn}` : 'missing'];
  }));
}

/** The derived frame and the frame the M0 default pins draw the same on every surface that reads a frame. */
function assertShipsAsM0(/** @type {Section} */ derived, /** @type {string} */ where) {
  assert.equal(derived.layout.frames.compact.places, undefined, `${where}: the frame is derived`);
  const frame = m0Frame(derived);
  const pinned = structuredClone(derived);
  pinned.layout.frames.compact = frame;
  assert.deepEqual(validateSection(pinned), [], `${where}: the M0 frame is valid`);
  assert.deepEqual(resolvePlaces(derived, 'compact'), frame.places, `${where}: the editor draws the M0 places`);
  assert.deepEqual(painted(derived, 'compact'), painted(pinned, 'compact'), `${where}: canvas`);
  assert.equal(renderLiveCss(derived, { frame: 'compact' }), renderLiveCss(pinned, { frame: 'compact' }),
    `${where}: live page`);
  assert.equal(renderLiveCss(derived), renderLiveCss(pinned), `${where}: live page at every width`);
  // The agent snapshot says which frame is pinned; every box in it is the same.
  const snap = (/** @type {Section} */ s, /** @type {boolean} */ pin) => {
    const { pinned: flag, ...rest } = buildWebSnapshot(s).frames.compact;
    assert.equal(flag, pin, `${where}: the snapshot says pinned: ${pin}`);
    return rest;
  };
  assert.deepEqual(snap(derived, false), snap(pinned, true), `${where}: agent snapshot`);
  // The stress preflight marks each box pinned or derived; where it projects them is the same.
  const boxes = (/** @type {Section} */ s, /** @type {boolean} */ pin) =>
    runStressSuite(s).cases.map(({ name, frames }) => {
      const compact = frames.find(({ frame: f }) => f === 'compact');
      return [name, compact?.boxes.map(({ pinned: flag, ...box }) => {
        assert.equal(flag, pin, `${where}: ${name} ${box.id} pinned: ${pin}`);
        return box;
      })];
    });
  assert.deepEqual(boxes(derived, false), boxes(pinned, true), `${where}: stress preflight`);
  return frame;
}

/** A seeded sweep of wide layouts: overlapping bands, unplaced children, focal points and odd ids. */
function sweep(count = 60) {
  let seed = 11;
  const next = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', '__proto__', 'constructor', 'toString'];
  /** @type {Section[]} */ const out = [];
  for (let k = 0; k < count; k++) {
    const n = 1 + next(6);
    const chosen = [...ids].sort(() => next(3) - 1).slice(0, n);
    /** @type {Record<string, Place>} */ const places = {};
    for (const id of chosen) {
      if (next(5) === 0) continue; // rule 4: a child with no wide place
      const r = 1 + next(8), c = 1 + next(20);
      const place = { area: /** @type {Place['area']} */ ([r, c, r + 1 + next(4), Math.min(25, c + 1 + next(10))]) };
      if (next(3) === 0) Object.assign(place, { focal: [next(101) / 100, next(101) / 100] });
      Object.defineProperty(places, id, { value: place, enumerable: true, writable: true, configurable: true });
    }
    const section = /** @type {Section} */ ({
      type: 'section', id: `sweep-${k}`, blocks: chosen.map((id) => ({ type: 'paragraph', id, text: id })),
      layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
        frames: { wide: { cols: 24, ref: true, places }, compact: { cols: 8 } } },
    });
    if (validateSection(section).length) continue;
    out.push(section);
  }
  assert.ok(out.length >= 40, `the sweep keeps ${out.length} valid sections`);
  return out;
}

test('both M0 scores choose a pinned suggestion, and the default starts the frame the editor draws', () => {
  for (const score of [M0_DEFAULT_POLICY.deriverScore, M0_DEFAULT_POLICY.baselineScore]) {
    assert.equal(chooseCompactMode(score), 'pin-suggestion');
  }
  assert.equal(M0_DEFAULT_POLICY.defaultMode, 'pin-suggestion');
  const frame = assertShipsAsM0(derivedCompact(), 'starting page');
  assert.deepEqual(frame.pin, { by: 'm0-default', reason: 'starts pinned from the wide reading-order suggestion' });
  assert.equal(frame.cols, M0_DEFAULT_POLICY.compactCols);
  // Wide reading order, full width, each block its wide height: h1, then the p1/img band left to right, then a1.
  assert.deepEqual(frame.places, {
    h1: { area: [1, 1, 4, 9] }, p1: { area: [4, 1, 7, 9] },
    img: { area: [7, 1, 11, 9], focal: [0.5, 0.4] }, a1: { area: [11, 1, 13, 9] },
  });
});

test('a sweep of wide layouts: every derived frame draws and ships as the frame the M0 default pins', () => {
  for (const section of sweep()) assertShipsAsM0(section, section.id);
});

test('a block id that names an Object.prototype property keeps its box in a derived frame', () => {
  const section = derivedCompact();
  const renames = { h1: '__proto__', p1: 'constructor', img: 'toString' };
  for (const block of section.blocks) block.id = renames[block.id] ?? block.id;
  const wide = section.layout.frames.wide;
  wide.places = JSON.parse(JSON.stringify(wide.places).replace(/"(h1|p1|img)":/g, (_, id) => `"${renames[id]}":`));
  assert.deepEqual(validateSection(section), []);
  // The bare deriver defines each id as plain data, so __proto__ is an own key with its box, never a prototype.
  assert.deepEqual(Object.getOwnPropertyDescriptor(suggestCompact(section, wide, 8), '__proto__')?.value,
    { area: [1, 1, 4, 9] });
  const frame = assertShipsAsM0(section, 'prototype ids');
  assert.deepEqual(Object.keys(frame.places).sort(), ['__proto__', 'a1', 'constructor', 'toString']);
  assert.notEqual(painted(section, 'compact').__proto__, 'missing');
  assert.deepEqual(Object.getOwnPropertyDescriptor(compactSuggestion(section, wide, 8), '__proto__')?.value,
    { area: [1, 1, 4, 9] });

  // A move in the derived frame pins all four boxes, the __proto__ heading's included.
  const { ctrl } = editor(section);
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'a1' }, { key: 'ArrowDown' }, resolvePlaces);
  assert.ok(op && ctrl.apply(op, 'Move'));
  const places = ctrl.section.layout.frames.compact.places;
  assert.deepEqual(Object.getOwnPropertyDescriptor(places, '__proto__')?.value, frame.places.__proto__);
  assert.deepEqual(validateSection(ctrl.section), []);
});

test('the first key move in a derived frame pins the M0 frame with only that box moved; Undo and Redo', () => {
  const { ctrl } = editor(derivedCompact());
  const frame = m0Frame(ctrl.section);
  // The keyboard's own planner: a derived frame's op carries the boxes it draws (seam 2 rule 1).
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'p1' }, { key: 'ArrowDown' }, resolvePlaces);
  assert.deepEqual(op?.derived, frame.places, 'the op pins exactly the M0 places');
  assert.ok(ctrl.apply(op, 'Move'));
  const moved = ctrl.section;
  assert.deepEqual(moved.layout.frames.compact.places, { ...frame.places, p1: { area: [5, 1, 8, 9] } },
    'the M0 frame, with only the moved box changed: nothing else jumps');
  assert.deepEqual(validateSection(moved), []);
  assert.deepEqual(moved.layout.frames.wide, derivedCompact().layout.frames.wide, 'wide is untouched');

  assert.ok(ctrl.undo());
  assert.equal(ctrl.section.layout.frames.compact.places, undefined, 'Undo derives the frame again');
  assertShipsAsM0(ctrl.section, 'after Undo');
  assert.ok(ctrl.redo());
  assert.deepEqual(ctrl.section, moved, 'Redo pins it again');
});

test('+ Block in a derived frame pins the M0 frame and stacks the new block under it; Undo derives it again', () => {
  const { ctrl } = editor(derivedCompact());
  const base = ctrl.section;
  const frame = m0Frame(base);
  const insertion = instantiateTemplate('paragraph', { section: base, doc: {}, schema: { fields: [] } },
    { frame: 'compact' });
  const ops = insertionOps(base, insertion);
  const first = ops.find((op) => op.op === 'place' && op.frame === 'compact');
  assert.deepEqual(first?.derived, frame.places, 'the first compact place pins exactly the M0 places');
  assert.ok(ctrl.apply(ops, insertion.label));
  const [id] = insertion.blockIds;
  const { places } = ctrl.section.layout.frames.compact;
  assert.deepEqual(Object.fromEntries(Object.entries(places).filter(([key]) => key !== id)), frame.places,
    'every block already there keeps its M0 box');
  assert.equal(places[id].area[0], 13, 'the new block starts under the last M0 box');
  assert.deepEqual(validateSection(ctrl.section), []);
  assert.ok(ctrl.undo());
  assert.equal(ctrl.section.layout.frames.compact.places, undefined);
  assert.deepEqual(ctrl.section, base);
});

test('Pin frame writes the M0 frame, and Reset to derived layout takes it back', () => {
  const { ctrl } = editor(derivedCompact());
  const frame = m0Frame(ctrl.section);
  // The place inspector's Pin frame op: the boxes the canvas draws, under the frame's pin or the owner's.
  const pin = { by: 'owner', reason: 'Pin frame' };
  assert.ok(ctrl.apply({ op: 'pin-frame', section: ctrl.section.id, frame: 'compact', pin,
    places: structuredClone(resolvePlaces(ctrl.section, 'compact')) }, 'Pin frame'));
  assert.deepEqual(ctrl.section.layout.frames.compact, { cols: 8, pin, places: frame.places });
  assert.ok(ctrl.apply({ op: 'pin-frame', section: ctrl.section.id, frame: 'compact', pin: null }, 'Reset'));
  assert.deepEqual(ctrl.section.layout.frames.compact, { cols: 8 });
  assertShipsAsM0(ctrl.section, 'after Reset');
  assert.ok(ctrl.undo());
  assert.deepEqual(ctrl.section.layout.frames.compact.places, frame.places);
});

test('across frame switches a derived frame follows wide; once pinned it holds its M0 boxes', () => {
  const { ctrl, view } = editor(derivedCompact(), 'wide');
  // Derived: a wide move changes the suggestion, and compact draws the M0 frame of the new wide layout.
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'a1', area: [1, 14, 3, 20] }, 'Move'));
  view.frame = 'compact';
  assert.equal(ctrl.activeFrame(), 'compact');
  const followed = assertShipsAsM0(ctrl.section, 'after a wide move');
  assert.deepEqual(followed.places.a1, { area: [4, 1, 6, 9] }, 'a1 now shares h1\'s band, so it reads second');

  // Pinned by a compact edit: a later wide move leaves the compact boxes where they are.
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'img' }, { key: 'ArrowRight', shiftKey: true },
    resolvePlaces);
  assert.equal(op, null, 'a full-width box cannot grow wider');
  const left = placeOpFor(ctrl.section, { frame: 'compact', id: 'img' }, { key: 'ArrowLeft', shiftKey: true },
    resolvePlaces);
  assert.ok(left && ctrl.apply(left, 'Resize'));
  const pinned = structuredClone(ctrl.section.layout.frames.compact);
  const [r0, , r1] = followed.places.img.area;
  assert.deepEqual(pinned.places, { ...followed.places, img: { ...followed.places.img, area: [r0, 1, r1, 8] } });
  view.frame = 'wide';
  assert.ok(ctrl.apply({ op: 'place', frame: 'wide', id: 'a1', area: [8, 2, 10, 8] }, 'Move back'));
  for (const frame of ['compact', 'wide', 'compact']) {
    view.frame = frame;
    assert.equal(ctrl.activeFrame(), frame);
    assert.deepEqual(ctrl.section.layout.frames.compact, pinned, `${frame}: the pinned frame holds`);
  }
  assert.deepEqual(resolvePlaces(ctrl.section, 'compact'), pinned.places);
});

test('a save and reload keeps the frame the M0 default pinned, and a derived frame reloads derived', () => {
  const { ctrl } = editor(derivedCompact());
  const op = placeOpFor(ctrl.section, { frame: 'compact', id: 'h1' }, { key: 'ArrowDown' }, resolvePlaces);
  assert.ok(op && ctrl.apply(op, 'Move'));
  // Save and reload: the draft goes out as JSON and comes back through the editor's own validation.
  const reloaded = editor(JSON.parse(JSON.stringify(ctrl.section))).ctrl.section;
  assert.deepEqual(reloaded, ctrl.section);
  assert.deepEqual(validateSection(reloaded), []);
  assert.deepEqual(reloaded.layout.frames.compact.places, { ...m0Frame(derivedCompact()).places,
    h1: { area: [2, 1, 5, 9] } });

  assert.ok(ctrl.undo());
  const derived = editor(JSON.parse(JSON.stringify(ctrl.section))).ctrl.section;
  assert.deepEqual(derived.layout.frames.compact, { cols: 8 });
  assertShipsAsM0(derived, 'a reloaded derived frame');
});
