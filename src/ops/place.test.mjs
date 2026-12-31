// The arrangement verbs on synthetic sections: each op and its inverse round trip, a derived frame pinned by its
// first place keeps its other boxes, and an op that would break seam 1 is refused and changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, OpRefused } from './place.js';
import { validateSection } from '../model/place.js';

/** @typedef {import('./place.js').PlaceOp} PlaceOp */

// A valid section: a pinned wide reference frame and a derived compact frame, built fresh for each case.
/** @returns {any} */
const fresh = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }, { type: 'text', id: 'p1' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        h1: { area: [1, 2, 5, 16], z: 1 },
        img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
});

// The derived compact boxes a caller would pass (a full-width stack).
/** @type {PlaceOp['derived']} */
const DERIVED = { h1: { area: [1, 1, 5, 9] }, img: { area: [5, 1, 16, 9] }, p1: { area: [16, 1, 17, 9] } };
const PIN = { by: 'owner', reason: 'image first' };

/** Applies `op`, checks the result is valid and changed, then that the inverse restores the start byte for byte. */
const roundTrip = (start, op) => {
  const before = JSON.stringify(start);
  const { section, inverse } = applyOp(start, op);
  assert.equal(JSON.stringify(start), before, 'the input is not changed');
  assert.deepEqual(validateSection(section), []);
  assert.notDeepEqual(section, start);
  const back = applyOp(section, inverse);
  assert.deepEqual(back.section, start);
  assert.equal(JSON.stringify(back.section), before);
  // The inverse of the inverse redoes the op.
  assert.deepEqual(applyOp(back.section, back.inverse).section, section);
  return section;
};

/** @returns {any} */
const pinnedCompact = () => {
  const s = fresh();
  s.layout.frames.compact = { cols: 8, pin: PIN, places: structuredClone(DERIVED) };
  return s;
};

test('place moves a placed block and its inverse puts it back, keeping its focal', () => {
  const s = roundTrip(fresh(), { op: 'place', section: 's1', frame: 'wide', id: 'img', area: [2, 10, 9, 25], z: 3 });
  assert.deepEqual(s.layout.frames.wide.places.img, { area: [2, 10, 9, 25], z: 3, focal: [0.4, 0.3] });
});

test('place without z keeps the old z, and a z added by place is taken out again by its inverse', () => {
  const kept = roundTrip(fresh(), { op: 'place', frame: 'wide', id: 'h1', area: [2, 2, 6, 16] });
  assert.equal(kept.layout.frames.wide.places.h1.z, 1);
  const s = roundTrip(pinnedCompact(), { op: 'place', frame: 'compact', id: 'h1', area: [1, 1, 5, 5], z: 2 });
  assert.deepEqual(s.layout.frames.compact.places.h1, { area: [1, 1, 5, 5], z: 2 });
});

test('place adds or clears focal, and its inverse restores the prior value or absence', () => {
  const edit = { op: 'place', frame: 'compact', id: 'img', area: DERIVED.img.area, focal: [0, 1] };
  const added = roundTrip(pinnedCompact(), edit);
  const { img } = added.layout.frames.compact.places;
  assert.deepEqual(img.focal, [0, 1]);
  assert.notEqual(img.focal, edit.focal);
  const cleared = roundTrip(added, { ...edit, focal: null });
  assert.deepEqual(cleared, pinnedCompact());
});

test('a focal edit and another block’s move commute in pinned and derived frames', () => {
  for (const frame of ['wide', 'compact']) {
    const start = fresh(), places = start.layout.frames[frame].places ?? DERIVED;
    /** @type {PlaceOp} */
    const focal = { op: 'place', frame, id: 'img', area: places.img.area, focal: [0.25, 0.75], derived: DERIVED };
    /** @type {PlaceOp} */
    const move = { op: 'place', frame, id: 'h1', area: [2, 2, 5, 7], derived: DERIVED };
    const focalThenMove = roundTrip(roundTrip(start, focal), move);
    assert.deepEqual(roundTrip(roundTrip(start, move), focal), focalThenMove);
    assert.deepEqual(focalThenMove.layout.frames[frame].places, {
      ...places, img: { ...places.img, focal: focal.focal }, h1: { ...places.h1, area: move.area },
    });
    if (frame === 'wide') {
      const { inverse } = applyOp(start, focal);
      assert.deepEqual(roundTrip(focalThenMove, inverse), applyOp(start, move).section);
    }
  }
});

test('place on a pinned frame gives a block its first place, and the inverse takes it out', () => {
  const s = roundTrip(fresh(), { op: 'place', frame: 'wide', id: 'p1', area: [12, 2, 14, 16] });
  assert.deepEqual(Object.keys(s.layout.frames.wide.places), ['h1', 'img', 'p1']);
});

test('a derived frame pinned by its first place keeps the other boxes where they were', () => {
  const op = { op: 'place', frame: 'compact', id: 'img', area: [1, 1, 6, 9], derived: DERIVED };
  const s = roundTrip(fresh(), op);
  const places = s.layout.frames.compact.places;
  assert.deepEqual(places.img, { area: [1, 1, 6, 9] });
  assert.deepEqual(places.h1, DERIVED.h1);
  assert.deepEqual(places.p1, DERIVED.p1);
  assert.equal('pin' in s.layout.frames.compact, false);
});

test('relate adds a relation at the end or at a given index, and unrelate takes it back', () => {
  const align = { rel: 'align', edge: 'top', blocks: ['h1', 'img'] };
  assert.deepEqual(roundTrip(fresh(), { op: 'relate', relation: align }).layout.relations[1], align);
  assert.deepEqual(roundTrip(fresh(), { op: 'relate', relation: align, at: 0 }).layout.relations[0], align);
});

test('unrelate takes a relation out and its inverse puts it back in the same place', () => {
  const s = fresh();
  s.layout.relations.push({ rel: 'align', edge: 'left', blocks: ['h1', 'p1'] });
  const out = roundTrip(s, { op: 'unrelate', section: 's1', index: 0 });
  assert.deepEqual(out.layout.relations, [{ rel: 'align', edge: 'left', blocks: ['h1', 'p1'] }]);
});

test('pin-frame pins a derived frame from its boxes, and null unpins it to derived again', () => {
  const pinned = roundTrip(fresh(), { op: 'pin-frame', frame: 'compact', pin: PIN, places: DERIVED });
  assert.deepEqual(pinned.layout.frames.compact, { cols: 8, pin: PIN, places: DERIVED });
  const derived = roundTrip(pinnedCompact(), { op: 'pin-frame', frame: 'compact', pin: null });
  assert.deepEqual(derived.layout.frames.compact, { cols: 8 });
});

test('pin-frame null on a frame pinned only by its places makes it derived, and the inverse restores them', () => {
  const s = roundTrip(fresh(), { op: 'pin-frame', frame: 'wide', pin: null });
  assert.deepEqual(s.layout.frames.wide, { cols: 24, ref: true });
});

test('pin-frame records a pin on a pinned frame without moving its places', () => {
  const s = roundTrip(fresh(), { op: 'pin-frame', frame: 'wide', pin: PIN });
  assert.deepEqual(s.layout.frames.wide.places, fresh().layout.frames.wide.places);
  assert.deepEqual(s.layout.frames.wide.pin, PIN);
});

/** Asserts `op` is refused with `code` and leaves the section as it was. */
const refused = (op, code, start = fresh()) => {
  const before = JSON.stringify(start);
  assert.throws(() => applyOp(start, op), (e) => e instanceof OpRefused && e.code === code);
  assert.equal(JSON.stringify(start), before);
};

test('an op that would break seam 1 is refused with its findings and changes nothing', () => {
  refused({ op: 'place', frame: 'wide', id: 'h1', area: [1, 20, 5, 30] }, 'invalid');
  refused({ op: 'place', frame: 'wide', id: 'h1', area: [5, 2, 5, 16] }, 'invalid');
  refused({ op: 'place', frame: 'wide', id: 'ghost', area: [1, 1, 2, 2] }, 'invalid');
  refused({ op: 'place', frame: 'wide', id: 'h1', area: [1, 2, 5, 16], z: 1.5 }, 'invalid');
  refused({ op: 'place', frame: 'wide', id: 'img', area: [1, 14, 12, 25], focal: [0, 1.1] }, 'invalid');
  refused({ op: 'relate', relation: { rel: 'align', edge: 'top', blocks: ['h1'] } }, 'invalid');
  refused({ op: 'relate', relation: { rel: 'near', block: 'h1' } }, 'invalid');
  refused({ op: 'pin-frame', frame: 'compact', pin: { by: 'owner' }, places: DERIVED }, 'invalid');
  try {
    applyOp(fresh(), { op: 'place', frame: 'wide', id: 'h1', area: [1, 20, 5, 30] });
  } catch (e) {
    assert.deepEqual(e.findings.map((f) => f.code), ['area-width']);
  }
});

test('a malformed op is refused and changes nothing', () => {
  refused({ op: 'place', frame: 'compact', id: 'h1', area: [1, 1, 5, 9] }, 'derived');
  refused({ op: 'pin-frame', frame: 'compact', pin: PIN }, 'derived');
  refused({ op: 'place', frame: 'page', id: 'h1', area: [1, 1, 5, 9] }, 'frame');
  refused({ op: 'unrelate', index: 1 }, 'index');
  refused({ op: 'relate', relation: { rel: 'lead', block: 'img' }, at: 5 }, 'index');
  refused({ op: 'place', frame: 'wide', id: 'p1', area: null }, 'area');
  refused({ op: 'place', section: 's2', frame: 'wide', id: 'h1', area: [1, 1, 2, 2] }, 'section');
  refused({ op: 'move-block', id: 'h1' }, 'op');
  refused({ op: 'toString' }, 'op');
});

test('a prototype-named frame or block is refused and Object.prototype stays clean', () => {
  for (const frame of ['__proto__', 'constructor', 'toString']) {
    refused({ op: 'place', frame, id: 'h1', area: [1, 1, 2, 2], derived: DERIVED }, 'frame');
    refused({ op: 'pin-frame', frame, pin: PIN, places: DERIVED }, 'frame');
  }
  // A prototype name keys a place only as one of the section's block ids; any other stranger is a seam 1 orphan.
  for (const id of ['__proto__', 'constructor', 'prototype'])
    refused({ op: 'place', frame: 'wide', id, area: [1, 1, 2, 2] }, 'id');
  refused({ op: 'place', frame: 'wide', id: 'toString', area: [1, 1, 2, 2] }, 'invalid');
  assert.equal(Object.hasOwn(Object.prototype, 'places'), false);
  assert.equal(Object.hasOwn(Object.prototype, 'pin'), false);
});

// A block id may be any string (src/model/migrate-section.js), and insert-after or a proposal can add a block called
// __proto__; place then has to arrange it too, as an own key of the places it writes.
for (const id of ['__proto__', 'constructor', 'prototype', 'toString']) {
  test(`a block called ${id} is placed, moved and taken out in a pinned frame and pins a derived one`, () => {
    const start = fresh();
    start.blocks[2].id = id;
    const ownPlace = (/** @type {any} */ s, /** @type {string} */ frame) =>
      Object.getOwnPropertyDescriptor(s.layout.frames[frame].places, id)?.value;
    const placed = roundTrip(start, { op: 'place', frame: 'wide', id, area: [12, 1, 14, 9], z: 2 });
    assert.deepEqual(ownPlace(placed, 'wide'), { area: [12, 1, 14, 9], z: 2 });
    assert.equal(Object.getPrototypeOf(placed.layout.frames.wide.places), Object.prototype);
    const moved = roundTrip(placed, { op: 'place', frame: 'wide', id, area: [13, 1, 15, 9] });
    assert.deepEqual(ownPlace(moved, 'wide'), { area: [13, 1, 15, 9], z: 2 });
    assert.equal(ownPlace(roundTrip(placed, { op: 'place', frame: 'wide', id, area: null }), 'wide'), undefined);

    const derived = JSON.parse(JSON.stringify(DERIVED).replace('"p1":', `${JSON.stringify(id)}:`));
    const pinned = roundTrip(start, { op: 'place', frame: 'compact', id, area: [16, 1, 18, 9], derived });
    assert.deepEqual(ownPlace(pinned, 'compact'), { area: [16, 1, 18, 9] });
    assert.deepEqual(pinned.layout.frames.compact.places.h1, DERIVED.h1);
    for (const key of ['area', 'z', 'places']) assert.equal(Object.hasOwn(Object.prototype, key), false, key);
  });
}

test('plain Compact unpin resets separate order and undo restores it with or without a pin note', () => {
  for (const note of [true, false]) {
    const page = pinnedCompact();
    page.layout.article = true;
    page.layout.compactOrder = 'separate';
    if (!note) delete page.layout.frames.compact.pin;
    const reset = roundTrip(page, { op: 'pin-frame', frame: 'compact', pin: null });
    assert.deepEqual(reset.layout.frames.compact, { cols: 8 });
    assert.equal(reset.layout.compactOrder, 'article');
  }
});
