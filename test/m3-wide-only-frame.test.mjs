// M3 "Derived frames ship at the default the M0 number chose", for a section that stores only its wide frame. Such a
// section still has a compact frame (src/model/place.js): derived, 8 columns, drawn from the M0 suggestion on every
// surface exactly as if it stored { cols: 8 }. The first edit that pins it stores it (src/ops/place.js), and that
// edit's inverse takes it out again, so Undo and Redo give the section back exactly. Proved without a browser.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { availableFrames, effectiveFrame, renderCanvas, resolvePlaces } from '../src/canvas/grid.js';
import { buildWebSnapshot } from '../src/core/web-snapshot.js';
import { initCompactFrame } from '../src/geometry/compact-policy.js';
import { runStressSuite } from '../src/geometry/stress.js';
import { createM1Page } from '../src/model/m1-page.js';
import { COMPACT_COLS, frameAt, frameNames, isImpliedFrame, validateSection } from '../src/model/place.js';
import { applyOp } from '../src/ops/place.js';
import { renderLiveCss } from '../scripts/lib/live-page.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { document } = new JSDOM('<!doctype html>').window;

/** @typedef {import('../src/model/types.js').Section} Section */
/** @typedef {import('../src/model/types.js').Place} Place */

/** The starting page, storing only its wide frame. */
function wideOnly() {
  const section = createM1Page();
  delete section.layout.frames.compact;
  return section;
}

/** `section` with its compact frame stored derived. @param {Section} section @param {object} [frame] */
function withCompact(section, frame = { cols: COMPACT_COLS }) {
  const out = structuredClone(section);
  out.layout.frames.compact = frame;
  return out;
}

/** Each block's painted grid row and column on the canvas. @param {Section} section @param {string} frame */
function painted(section, frame) {
  const canvas = document.createElement('section');
  renderCanvas(canvas, section, frame, { selected: [], lifted: null });
  const nodes = [...canvas.querySelectorAll('[data-block-id]')];
  return [canvas.dataset.frame, canvas.dataset.cols, ...section.blocks.map(({ id }) => {
    const node = /** @type {HTMLElement | undefined} */ (nodes.find((n) => n.getAttribute('data-block-id') === id));
    return node ? `${id}: ${node.style.gridRow} | ${node.style.gridColumn}` : `${id}: missing`;
  })];
}

/** Seeded wide-only layouts: overlapping bands, unplaced children, focal points and prototype-named ids. */
function sweep(count = 40) {
  let seed = 7;
  const next = (/** @type {number} */ n) => (seed = (seed * 48271) % 2147483647) % n;
  const ids = ['a', 'b', 'c', 'd', '__proto__', 'constructor', 'toString'];
  /** @type {Section[]} */ const out = [];
  for (let k = 0; k < count; k++) {
    const chosen = [...ids].sort(() => next(3) - 1).slice(0, 1 + next(5));
    /** @type {Record<string, Place>} */ const places = {};
    for (const id of chosen) {
      if (next(5) === 0) continue;
      const r = 1 + next(8), c = 1 + next(20);
      const place = { area: /** @type {Place['area']} */ ([r, c, r + 1 + next(4), Math.min(25, c + 1 + next(10))]) };
      if (next(3) === 0) Object.assign(place, { focal: [next(101) / 100, next(101) / 100] });
      Object.defineProperty(places, id, { value: place, enumerable: true, writable: true, configurable: true });
    }
    const section = /** @type {Section} */ ({
      type: 'section', id: `wide-only-${k}`, blocks: chosen.map((id) => ({ type: 'paragraph', id, text: id })),
      layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
        frames: { wide: { cols: 24, ref: true, places } } },
    });
    if (!validateSection(section).length) out.push(section);
  }
  assert.ok(out.length >= 30, `the sweep keeps ${out.length} valid sections`);
  return out;
}

test('a section that stores only wide has a derived 8-column compact frame, and no other frame is implied', () => {
  const section = wideOnly();
  assert.deepEqual(validateSection(section), []);
  assert.equal(isImpliedFrame(section, 'compact'), true);
  assert.deepEqual(frameAt(section, 'compact'), { cols: 8 });
  assert.deepEqual(frameNames(section), ['wide', 'compact']);
  assert.deepEqual(availableFrames(section), ['wide', 'compact']);
  assert.equal(effectiveFrame(section, 'compact'), 'compact');
  // The implied frame is a new object each time, never stored.
  /** @type {any} */ (frameAt(section, 'compact')).places = {};
  assert.deepEqual(section, wideOnly());

  // A stored compact frame is the stored one; only the compact name, next to a wide reference, is implied.
  const stored = createM1Page();
  assert.equal(isImpliedFrame(stored, 'compact'), false);
  assert.equal(frameAt(stored, 'compact'), stored.layout.frames.compact);
  for (const name of ['phone', 'tablet', 'page', 'mail', '__proto__', 'constructor', 'toString', 'Compact']) {
    assert.equal(isImpliedFrame(section, name), false, name);
    assert.equal(frameAt(section, name), undefined, name);
    assert.equal(effectiveFrame(section, name), 'wide', name);
    assert.deepEqual(resolvePlaces(section, name), section.layout.frames.wide.places, name);
  }
  // No wide reference, no implied compact frame.
  const narrow = createM1Page();
  delete narrow.layout.frames.wide;
  narrow.layout.frames.compact.ref = true;
  assert.equal(frameAt(narrow, 'wide'), undefined);
  assert.equal(effectiveFrame(narrow, 'wide'), 'compact');
  const unref = withCompact(section);
  delete unref.layout.frames.compact;
  delete unref.layout.frames.wide.ref;
  assert.equal(isImpliedFrame(unref, 'compact'), false);
  assert.deepEqual(frameNames(null), []);
  assert.equal(frameAt({ layout: { frames: null } }, 'compact'), undefined);
});

test('every surface draws a wide-only section\'s compact frame as the frame the M0 default starts', () => {
  for (const section of [wideOnly(), ...sweep()]) {
    const where = section.id;
    const derived = withCompact(section);
    const m0 = initCompactFrame(section);
    assert.equal(m0.mode, 'pin-suggestion');
    const pinned = m0.section;
    assert.deepEqual(resolvePlaces(section, 'compact'), pinned.layout.frames.compact.places, `${where}: M0 places`);
    assert.deepEqual(painted(section, 'compact'), painted(derived, 'compact'), `${where}: canvas`);
    assert.deepEqual(painted(section, 'compact'), painted(pinned, 'compact'), `${where}: canvas, M0 frame`);
    assert.equal(painted(section, 'compact')[1], '8', `${where}: 8 columns`);
    assert.equal(renderLiveCss(section, { frame: 'compact' }), renderLiveCss(pinned, { frame: 'compact' }),
      `${where}: live page`);
    assert.equal(renderLiveCss(section), renderLiveCss(derived), `${where}: live page at every width`);
    assert.deepEqual(buildWebSnapshot(section), buildWebSnapshot(derived), `${where}: agent snapshot`);
    const stress = runStressSuite(section);
    assert.deepEqual(stress, runStressSuite(derived), `${where}: stress preflight`);
    for (const { name, frames } of stress.cases) {
      assert.deepEqual(frames.map(({ frame }) => frame), ['wide', 'compact'], `${where}: ${name} projects compact`);
    }
  }
  // The phone no longer gets the wide boxes; wide draws as it did.
  const section = wideOnly();
  assert.deepEqual(painted(section, 'wide'), painted(createM1Page(), 'wide'));
  assert.notEqual(renderLiveCss(section, { frame: 'compact' }), renderLiveCss(section, { frame: 'wide' }));
  assert.deepEqual(resolvePlaces(section, 'compact').img, { area: [7, 1, 11, 9], focal: [0.5, 0.4] });
});

test('the first edit stores the compact frame, keeps wide and its focal points, and Undo takes it out', () => {
  const section = wideOnly();
  const wide = structuredClone(section.layout.frames.wide);
  const derived = resolvePlaces(section, 'compact');
  /** Applies `op`, its inverse (Undo) and the inverse's inverse (Redo); each gives back its section exactly. */
  const roundTrip = (/** @type {Section} */ base, /** @type {any} */ op) => {
    const before = structuredClone(base);
    const { section: after, inverse } = applyOp(base, op);
    assert.deepEqual(base, before, 'the section passed in is never changed');
    assert.deepEqual(validateSection(after), []);
    assert.deepEqual(after.layout.frames.wide, wide, 'wide is untouched');
    const undone = applyOp(after, inverse);
    assert.deepEqual(undone.section, before, 'Undo');
    assert.deepEqual(applyOp(undone.section, undone.inverse).section, after, 'Redo');
    return { after, inverse };
  };

  const move = { op: 'place', section: section.id, frame: 'compact', id: 'p1', area: [4, 1, 6, 9], derived };
  const moved = roundTrip(section, move);
  assert.deepEqual(moved.inverse, { op: 'pin-frame', section: section.id, frame: 'compact', pin: null, places: null,
    implied: true });
  assert.deepEqual(moved.after.layout.frames.compact, { cols: 8, places: { ...derived, p1: { area: [4, 1, 6, 9] } } });
  assert.deepEqual(moved.after.layout.frames.compact.places.img.focal, [0.5, 0.4], 'the wide focal point is copied');
  // Once stored, a further edit is an ordinary pinned edit: its Undo keeps the frame.
  assert.deepEqual(roundTrip(moved.after, { op: 'place', frame: 'compact', id: 'a1', area: [13, 1, 14, 5] }).inverse,
    { op: 'place', frame: 'compact', id: 'a1', area: [11, 1, 13, 9], z: null });

  // A focal point set in compact stays in compact (M3 focal points hold in every frame).
  const focal = roundTrip(section, { op: 'place', frame: 'compact', id: 'img', area: [7, 1, 11, 9], focal: [0.1, 0.9],
    derived });
  assert.deepEqual(focal.after.layout.frames.compact.places.img, { area: [7, 1, 11, 9], focal: [0.1, 0.9] });
  assert.deepEqual(focal.after.layout.frames.wide.places.img.focal, [0.5, 0.4]);

  // Pin frame stores the drawn boxes; pinning again changes nothing and its Undo keeps the frame; Reset unpins.
  const pin = { by: 'owner', reason: 'Pin frame' };
  const pinOp = { op: 'pin-frame', frame: 'compact', pin, places: derived };
  const pinned = roundTrip(section, pinOp);
  assert.deepEqual(pinned.after.layout.frames.compact, { cols: 8, pin, places: derived });
  const again = applyOp(pinned.after, pinOp);
  assert.deepEqual(again.section, pinned.after, 're-pinning is idempotent');
  assert.deepEqual(again.inverse, { op: 'pin-frame', frame: 'compact', pin, places: derived });
  assert.deepEqual(applyOp(again.section, again.inverse).section, pinned.after);
  const reset = roundTrip(pinned.after, { op: 'pin-frame', frame: 'compact', pin: null });
  assert.deepEqual(reset.after.layout.frames.compact, { cols: 8 });
  // Reset on the implied frame stores it derived; its Undo leaves the section wide-only again.
  assert.deepEqual(roundTrip(section, { op: 'pin-frame', frame: 'compact', pin: null }).after.layout.frames.compact,
    { cols: 8 });
});

test('an edit that cannot apply is refused and leaves a wide-only section as it was', () => {
  const section = wideOnly();
  const before = structuredClone(section);
  const derived = resolvePlaces(section, 'compact');
  const refused = (/** @type {Section} */ base, /** @type {any} */ op, /** @type {string} */ code) => {
    const copy = structuredClone(base);
    assert.throws(() => applyOp(base, op), (e) => e.name === 'OpRefused' && e.code === code, JSON.stringify(op));
    assert.deepEqual(base, copy);
  };
  refused(section, { op: 'place', frame: 'compact', id: 'p1', area: [4, 1, 6, 9] }, 'derived');
  refused(section, { op: 'place', frame: 'compact', id: 'p1', area: null, derived }, 'area');
  refused(section, { op: 'place', frame: 'compact', id: 'p1', area: [4, 1, 6, 10], derived }, 'invalid');
  refused(section, { op: 'pin-frame', frame: 'compact', pin: { by: 'owner', reason: 'Pin' } }, 'derived');
  for (const frame of ['phone', 'tablet', 'page', '__proto__', 'constructor', 'toString', 7, null]) {
    refused(section, { op: 'place', frame, id: 'p1', area: [4, 1, 6, 9], derived }, 'frame');
    refused(section, { op: 'pin-frame', frame, pin: null }, 'frame');
  }
  // `implied` only takes out a compact frame that storing it again gives back exactly.
  refused(section, { op: 'pin-frame', frame: 'compact', pin: null, implied: true }, 'frame');
  refused(section, { op: 'pin-frame', frame: 'wide', pin: null, implied: true }, 'implied');
  for (const value of [false, 'yes', 1]) {
    refused(withCompact(section), { op: 'pin-frame', frame: 'compact', pin: null, implied: value }, 'implied');
  }
  refused(withCompact(section, { cols: 4 }), { op: 'pin-frame', frame: 'compact', pin: null, implied: true },
    'implied');
  refused(withCompact(section, { cols: 8, ref: false }),
    { op: 'pin-frame', frame: 'compact', pin: null, implied: true }, 'implied');
  const narrow = createM1Page();
  delete narrow.layout.frames.wide;
  narrow.layout.frames.compact.ref = true;
  refused(narrow, { op: 'pin-frame', frame: 'compact', pin: null, implied: true }, 'implied');
  assert.deepEqual(section, before);
  assert.equal(Object.hasOwn(section.layout.frames, 'compact'), false);
});
