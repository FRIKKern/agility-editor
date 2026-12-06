// Seam 1's place layout on a synthetic wide + compact section: it passes, and each rule has a case that fails.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSection, isPinned, readingOrder } from './place.js';

/** A fresh valid section: a reference wide frame and a pinned compact frame over two children. Typed loosely so
 * the cases below can break it. @returns {any} */
const valid = () => ({
  type: 'section', id: 's1',
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true,
        places: { t: { area: [1, 2, 5, 16], z: 1 }, m: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8, pin: { by: 'owner', reason: 'media first' },
        places: { m: { area: [1, 1, 6, 9] }, t: { area: [6, 1, 9, 9] } } },
    },
    relations: [{ rel: 'lead', block: 't' }, { rel: 'align', edge: 'top', blocks: ['t', 'm'] }],
  },
  blocks: [{ type: 'heading', id: 't' }, { type: 'image', id: 'm' }],
});

const codes = (s) => validateSection(s).map((f) => `${f.code} ${f.path}`);

test('a valid wide + compact section has no findings', () => {
  assert.deepEqual(validateSection(valid()), []);
});

test('focal at the ends of 0..1 and an area ending on the last column line pass', () => {
  const s = valid();
  s.layout.frames.wide.places.m = { area: [1, 1, 2, 25], focal: [0, 1] };
  assert.deepEqual(validateSection(s), []);
});

test('a section with no layout, or another mode, has no place findings', () => {
  const s = valid();
  delete s.layout;
  assert.deepEqual(validateSection(s), []);
  assert.deepEqual(validateSection({ ...valid(), layout: { mode: 'stack' } }), []);
});

/** [name, how to break a valid section, the finding it must give] */
const BROKEN = [
  ['area with 3 lines', (s) => { s.layout.frames.wide.places.t.area = [1, 2, 5]; },
    'area layout.frames.wide.places.t.area'],
  ['area line below 1', (s) => { s.layout.frames.wide.places.t.area = [0, 2, 5, 16]; },
    'area layout.frames.wide.places.t.area'],
  ['area line not an integer', (s) => { s.layout.frames.compact.places.m.area = [1, 1.5, 6, 9]; },
    'area layout.frames.compact.places.m.area'],
  ['area rows not increasing', (s) => { s.layout.frames.wide.places.t.area = [5, 2, 5, 16]; },
    'area layout.frames.wide.places.t.area'],
  ['area columns not increasing', (s) => { s.layout.frames.wide.places.t.area = [1, 16, 5, 2]; },
    'area layout.frames.wide.places.t.area'],
  ['area past cols + 1', (s) => { s.layout.frames.compact.places.t.area = [6, 1, 9, 10]; },
    'area layout.frames.compact.places.t.area'],
  ['no frame has ref', (s) => { delete s.layout.frames.wide.ref; }, 'ref layout.frames'],
  ['two frames have ref', (s) => { s.layout.frames.compact.ref = true; }, 'ref layout.frames'],
  ['cols not a whole number', (s) => { s.layout.frames.compact.cols = 0; }, 'cols layout.frames.compact.cols'],
  ['a place keyed by an id that is not a child',
    (s) => { s.layout.frames.compact.places.gone = { area: [9, 1, 10, 9] }; },
    'place-not-child layout.frames.compact.places.gone'],
  ['focal above 1', (s) => { s.layout.frames.wide.places.m.focal = [0.4, 1.2]; },
    'focal layout.frames.wide.places.m.focal'],
  ['focal below 0', (s) => { s.layout.frames.wide.places.m.focal = [-0.1, 0.3]; },
    'focal layout.frames.wide.places.m.focal'],
  ['focal with one value', (s) => { s.layout.frames.wide.places.m.focal = [0.4]; },
    'focal layout.frames.wide.places.m.focal'],
  ['a relation outside the vocabulary', (s) => { s.layout.relations[0].rel = 'follow'; },
    'relation-rel layout.relations.0.rel'],
  ['lead with no block', (s) => { delete s.layout.relations[0].block; }, 'relation-lead layout.relations.0.block'],
  ['align with one block', (s) => { s.layout.relations[1].blocks = ['t']; },
    'relation-align layout.relations.1.blocks'],
  ['align naming one block twice', (s) => { s.layout.relations[1].blocks = ['t', 't']; },
    'relation-align layout.relations.1.blocks'],
  ['align with no edge', (s) => { delete s.layout.relations[1].edge; }, 'relation-align layout.relations.1.edge'],
  ['align with an edge outside top, bottom, left, right', (s) => { s.layout.relations[1].edge = 'middle'; },
    'relation-align layout.relations.1.edge'],
  ['grid row as a value', (s) => { s.layout.grid.row = '48px'; }, 'grid-token layout.grid.row'],
  ['grid gap as a number', (s) => { s.layout.grid.gap = 16; }, 'grid-token layout.grid.gap'],
];

for (const [name, breakIt, want] of BROKEN) {
  test(`fails: ${name}`, () => {
    const s = valid();
    breakIt(s);
    const got = validateSection(s);
    assert.deepEqual(got.map((f) => `${f.code} ${f.path}`), [want], name);
    assert.ok(got[0].message.length > 0, 'a finding says why');
  });
}

test('every finding has a code, a path and a message', () => {
  const s = valid();
  s.layout.grid = { row: '1rem', gap: '1rem' };
  s.layout.frames.compact.ref = true;
  const got = validateSection(s);
  assert.equal(got.length, 3);
  for (const f of got) assert.deepEqual(Object.keys(f).sort(), ['code', 'message', 'path']);
  assert.ok(codes(s).includes('ref layout.frames'));
});

test('isPinned: a frame with places is pinned, one without is derived', () => {
  const s = valid();
  assert.equal(isPinned(s.layout.frames.compact), true);
  assert.equal(isPinned(s.layout.frames.wide), true);
  assert.equal(isPinned({ cols: 8 }), false);
  assert.equal(isPinned({ cols: 8, pin: { by: 'owner', reason: 'r' } }), false);
});

test('readingOrder is block order, whatever the places say', () => {
  const s = valid();
  assert.deepEqual(readingOrder(s), ['t', 'm']);
  s.blocks.reverse();
  assert.deepEqual(readingOrder(s), ['m', 't']);
  assert.deepEqual(readingOrder({ type: 'section', id: 's2', blocks: [] }), []);
});
