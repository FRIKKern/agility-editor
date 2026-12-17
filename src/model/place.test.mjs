// The place layout validator against seam 1, on synthetic sections: one passing case, then one failing case per rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSection, isPinned, readingOrder } from './place.js';

// A valid section with a wide reference frame and a pinned compact frame, built fresh for each case. Typed any, so
// each case may break it in ways a Section type would refuse.
/** @returns {any} */
const valid = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        h1: { area: [1, 2, 5, 16], z: 1 },
        img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8, pin: { by: 'owner', reason: 'image first' }, places: {
        img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
    },
    relations: [{ rel: 'lead', block: 'h1' }, { rel: 'align', edge: 'top', blocks: ['h1', 'img'] }],
  },
});

/** The codes the validator finds after `change` edits a fresh valid section. */
const codes = (change) => {
  const s = valid();
  change(s);
  return validateSection(s).map((f) => f.code);
};
const wide = (s) => s.layout.frames.wide;

test('a valid wide and compact section has no findings', () => {
  assert.deepEqual(validateSection(valid()), []);
});

test('a derived compact frame (no places) is valid and not pinned', () => {
  const s = valid();
  delete s.layout.frames.compact.places;
  delete s.layout.frames.compact.pin;
  assert.deepEqual(validateSection(s), []);
  assert.equal(isPinned(s.layout.frames.compact), false);
  assert.equal(isPinned(s.layout.frames.wide), true);
});

test('reading order is block order, not the order of places', () => {
  assert.deepEqual(readingOrder(valid()), ['h1', 'img']);
  assert.deepEqual(readingOrder({}), []);
});

test('an area is 4 integers >= 1', () => {
  assert.deepEqual(codes((s) => { wide(s).places.h1.area = [0, 2, 5, 16]; }), ['area']);
  assert.deepEqual(codes((s) => { wide(s).places.h1.area = [1, 2, 5]; }), ['area']);
  assert.deepEqual(codes((s) => { wide(s).places.h1.area = [1, 2.5, 5, 16]; }), ['area']);
});

test('an area starts its rows before it ends them', () => {
  assert.deepEqual(codes((s) => { wide(s).places.h1.area = [5, 2, 5, 16]; }), ['area-rows']);
});

test('an area starts its columns before it ends them', () => {
  assert.deepEqual(codes((s) => { wide(s).places.h1.area = [1, 16, 5, 16]; }), ['area-cols']);
});

test('an area ends at cols + 1 at the latest', () => {
  assert.deepEqual(codes((s) => { wide(s).places.img.area = [1, 14, 12, 26]; }), ['area-width']);
  assert.deepEqual(codes((s) => { s.layout.frames.compact.places.h1.area = [6, 1, 9, 10]; }), ['area-width']);
});

test('exactly one frame has ref: true', () => {
  assert.deepEqual(codes((s) => { delete wide(s).ref; }), ['ref']);
  assert.deepEqual(codes((s) => { s.layout.frames.compact.ref = true; }), ['ref']);
});

test('a place keyed by an id that is not a child is a finding, not a drop', () => {
  const s = valid();
  s.layout.frames.compact.places.gone = { area: [9, 1, 10, 9] };
  const found = validateSection(s);
  assert.deepEqual(found.map((f) => [f.code, f.path]), [['place-orphan', 'layout.frames.compact.places.gone']]);
});

test('focal values are in 0..1', () => {
  assert.deepEqual(codes((s) => { wide(s).places.img.focal = [1.2, 0.3]; }), ['focal']);
  assert.deepEqual(codes((s) => { wide(s).places.img.focal = [-0.1, 0.3]; }), ['focal']);
  assert.deepEqual(codes((s) => { wide(s).places.img.focal = [0.5]; }), ['focal']);
});

test('the relation vocabulary is lead and align', () => {
  assert.deepEqual(codes((s) => { s.layout.relations.push({ rel: 'follow', block: 'h1' }); }), ['rel']);
});

test('lead names one block that is a child', () => {
  assert.deepEqual(codes((s) => { s.layout.relations[0] = { rel: 'lead' }; }), ['lead']);
  assert.deepEqual(codes((s) => { s.layout.relations[0].block = 'gone'; }), ['relation-block']);
});

test('align needs 2+ ids and an edge', () => {
  assert.deepEqual(codes((s) => { s.layout.relations[1].blocks = ['h1']; }), ['align-blocks']);
  assert.deepEqual(codes((s) => { delete s.layout.relations[1].edge; }), ['align-edge']);
  assert.deepEqual(codes((s) => { s.layout.relations[1].edge = 'middle'; }), ['align-edge']);
  assert.deepEqual(codes((s) => { s.layout.relations[1].blocks = ['h1', 'gone']; }), ['relation-block']);
});

test('grid row and gap are token names, never values', () => {
  assert.deepEqual(codes((s) => { s.layout.grid.row = '48px'; }), ['grid-token']);
  assert.deepEqual(codes((s) => { s.layout.grid.gap = 16; }), ['grid-token']);
});

test('the mode is place', () => {
  assert.deepEqual(codes((s) => { s.layout.mode = 'grid'; }), ['mode']);
});

test('frame names are wide and compact; page, mail and cell are reserved', () => {
  const add = (name) => (s) => { s.layout.frames[name] = { cols: 8 }; };
  assert.deepEqual(codes(add('tablet')), ['frame-name']);
  assert.deepEqual(codes(add('page')), ['frame-reserved']);
});

test('a section that is not one, or has no layout, is a finding and never a throw', () => {
  assert.deepEqual(validateSection(null).map((f) => f.code), ['section']);
  assert.deepEqual(codes((s) => { delete s.layout; }), ['layout']);
});

test('blocks that are not a list are a finding, and a block that is not a record is passed over; never a throw', () => {
  for (const blocks of [{}, 'h1', 5]) assert.deepEqual(codes((s) => { s.blocks = blocks; }), ['blocks', 'place-orphan',
    'place-orphan', 'place-orphan', 'place-orphan', 'relation-block', 'relation-block', 'relation-block'], `${blocks}`);
  assert.deepEqual(codes((s) => { s.blocks.push(null, 7); }), []);
});

test('a section whose block list or a block is a proxy that throws is a finding and never a throw', () => {
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  // Every trap throws: the validator reads own data alone (ownKeys and descriptors), never through `get`.
  const hostile = { get: () => () => { throw revoked(); } };
  const throwing = new Proxy([], new Proxy({}, hostile));
  const block = new Proxy({}, new Proxy({}, hostile));
  // A throw is caught here, never inspected: the runner itself would read a thrown revoked proxy and fault.
  const check = (/** @type {unknown} */ section) => {
    try { return validateSection(section); } catch { return 'threw'; }
  };
  /** @type {((s: any) => unknown)[]} */
  const changes = [
    (s) => { s.blocks = revoked(); }, (s) => { s.blocks = throwing; }, (s) => { s.blocks = [block]; },
    (s) => { s.layout = revoked(); }, () => revoked(),
  ];
  for (const change of changes) {
    const section = valid();
    const value = change(section) ?? section;
    assert.deepEqual(check(value), [{ code: 'section', path: '',
      message: 'a section is data the validator can read' }]);
  }
});
