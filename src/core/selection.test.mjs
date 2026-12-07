import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshot } from '../geometry/snapshot.js';
import { createStack } from '../history/stack.js';
import { validateSection } from '../model/place.js';
import { groupBounds, planGroupAlign, planGroupMove, selectInRect, toggleSelection } from './selection.js';

/** @returns {import('../model/types.js').Section} */
const section = () => ({
  type: 'section',
  id: 's1',
  blocks: ['b2', 'b3', 'b1', 'b4'].map((id) => ({ type: 'text', id })),
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 8,
        ref: true,
        places: {
          b1: { area: [2, 2, 4, 5], z: 3, focal: [0.25, 0.75] },
          b2: { area: [5, 6, 8, 8] },
          b4: { area: [9, 1, 10, 2] },
        },
      },
      compact: { cols: 5 },
    },
    relations: [],
  },
});
/** @returns {Record<string, import('../model/types.js').Place>} */
const derivedPlaces = () => ({
  b1: { area: [2, 1, 4, 3], z: 3 },
  b2: { area: [5, 4, 8, 6] },
  b3: { area: [8, 1, 9, 6] },
  b4: { area: [9, 1, 10, 6] },
});
const ids = Object.freeze(['b1', 'b2']);

/** @returns {import('../ops/place.js').PlaceOp} */
const place = (id, area, frame = 'wide') => ({ op: 'place', section: 's1', frame, id, area });

test('toggle adds and removes ids in reading order without changing its inputs', () => {
  const doc = section();
  const start = Object.freeze(['b1']);
  const added = toggleSelection(doc, start, 'b2');
  assert.deepEqual(added, ['b2', 'b1']);
  assert.deepEqual(toggleSelection(doc, added, 'b1'), ['b2']);
  assert.deepEqual(toggleSelection(doc, ['b2'], 'b2'), []);
  assert.deepEqual(toggleSelection(doc, ['missing', 'b2', 'b2'], 'unknown'), ['b2']);
  assert.deepEqual(start, ['b1']);
  assert.deepEqual(doc, section());
});

test('grid marquee selects partially overlapped places in reading order from either drag direction', () => {
  const doc = section();
  assert.deepEqual(selectInRect(doc, 'wide', [3, 4, 7, 7]), ['b2', 'b1']);
  assert.deepEqual(selectInRect(doc, 'wide', [7, 7, 3, 4]), ['b2', 'b1']);
  assert.deepEqual(selectInRect(doc, 'wide', [2, 5, 4, 6]), []);
  assert.deepEqual(selectInRect(doc, 'wide', [3, 3, 3, 4]), []);
  assert.deepEqual(selectInRect(doc, 'missing', [1, 1, 20, 20]), []);
});

test('pixel marquee uses measured track widths and gaps on the gesture coordinate scale', () => {
  const doc = section();
  const grid = snapshot({ left: 100, cols: [20, 40, 50, 70, 30, 60, 45, 35],
    rows: Array(10).fill(15), columnGap: 10, rowGap: 5 });
  const options = { snapshot: grid };
  const reverse = { x: 380, y: 100, width: -100, height: -60 };
  assert.deepEqual(selectInRect(doc, 'wide', reverse, options), ['b2', 'b1']);
  assert.deepEqual(selectInRect(doc, 'wide', { x: 309.5, y: 30, width: 1, height: 1 }, options), ['b1']);
  assert.deepEqual(selectInRect(doc, 'wide', { x: 310, y: 20, width: 10, height: 30 }, options), []);
  assert.deepEqual(selectInRect(doc, 'wide', { x: 131, y: 55, width: 5, height: 5 }, options), []);
  assert.deepEqual(selectInRect(doc, 'wide', { x: 140, y: 20, width: 0, height: 30 }, options), []);
});

test('marquee uses derived places when supplied, and pinned places take precedence', () => {
  const doc = section();
  const opts = { derived: derivedPlaces() };
  assert.deepEqual(selectInRect(doc, 'compact', [1, 1, 10, 6], opts), ['b2', 'b3', 'b1', 'b4']);
  assert.deepEqual(selectInRect(doc, 'wide', [1, 1, 20, 20], opts), ['b2', 'b1', 'b4']);
  assert.deepEqual(selectInRect(doc, 'compact', [1, 1, 10, 6]), []);
});

test('group bounds encloses only the selected boxes and returns fresh grid lines', () => {
  const doc = section();
  assert.deepEqual(groupBounds(doc, 'wide', ids), [2, 2, 8, 8]);
  const single = groupBounds(doc, 'wide', ['b1', 'b1']);
  assert.deepEqual(single, [2, 2, 4, 5]);
  single[0] = 99;
  assert.deepEqual(doc, section());
  assert.deepEqual(groupBounds(doc, 'compact', ids, { derived: derivedPlaces() }), [2, 1, 8, 6]);
});

test('a missing member or frame cannot produce a partial group edit', () => {
  const doc = section();
  for (const selection of [[], ['b1', 'missing'], ['b1', 'b3']]) {
    assert.equal(groupBounds(doc, 'wide', selection), null);
    assert.deepEqual(planGroupMove(doc, 'wide', selection, [1, 1]), []);
    assert.deepEqual(planGroupAlign(doc, 'wide', selection, 'left'), []);
  }
  assert.deepEqual(planGroupMove(doc, 'missing', ids, [1, 1]), []);
  assert.deepEqual(planGroupAlign(doc, 'compact', ids, 'left'), []);
});

test('group move clamps once at the near and far grid lines, keeping sizes and offsets', () => {
  const doc = section();
  assert.deepEqual(planGroupMove(doc, 'wide', ids, [-30, -50]), [
    place('b2', [4, 5, 7, 7]),
    place('b1', [1, 1, 3, 4]),
  ]);
  assert.deepEqual(planGroupMove(doc, 'wide', ['b1', 'b2', 'b1'], [-30, 50]), [
    place('b2', [4, 7, 7, 9]),
    place('b1', [1, 3, 3, 6]),
  ]);
  assert.deepEqual(planGroupMove(doc, 'wide', ids, [30, 0]), [
    place('b2', [35, 6, 38, 8]),
    place('b1', [32, 2, 34, 5]),
  ]);
  assert.deepEqual(doc, section());
});

test('a group move with zero effective delta emits no ops', () => {
  const doc = section();
  assert.deepEqual(planGroupMove(doc, 'wide', ids, [0, 0]), []);
  assert.deepEqual(planGroupMove(doc, 'wide', [...ids, 'b4'], [0, -10]), []);
});

test('each alignment moves only the members off the chosen group edge and keeps their spans', () => {
  const doc = section();
  assert.deepEqual(planGroupAlign(doc, 'wide', ids, 'left'), [place('b2', [5, 2, 8, 4])]);
  assert.deepEqual(planGroupAlign(doc, 'wide', ids, 'right'), [place('b1', [2, 5, 4, 8])]);
  assert.deepEqual(planGroupAlign(doc, 'wide', ids, 'top'), [place('b2', [2, 6, 5, 8])]);
  assert.deepEqual(planGroupAlign(doc, 'wide', ids, 'bottom'), [place('b1', [6, 2, 8, 5])]);
  assert.deepEqual(planGroupAlign(doc, 'wide', ['b1'], 'bottom'), []);
  assert.deepEqual(doc, section());
});

test('UNDO-1 holds for group move and group alignment as single history gestures', () => {
  const doc = section();
  const selected = { section: doc.id, ids: ['b2', 'b1', 'b4'] };
  const move = planGroupMove(doc, 'wide', selected.ids, [1, 0]);
  const align = planGroupAlign(doc, 'wide', selected.ids, 'bottom');
  assert.deepEqual(align, [place('b2', [7, 6, 10, 8]), place('b1', [8, 2, 10, 5])]);
  for (const ops of [move, align]) {
    assert.ok(ops.length > 1);
    const history = createStack();
    const after = history.gesture(doc, 'Arrange selected blocks', ops, { before: selected, after: selected }).section;
    assert.equal(history.steps().length, 1);
    assert.deepEqual(validateSection(after), []);
    assert.deepEqual(after.blocks, doc.blocks);
    assert.deepEqual(after.layout.frames.wide.places.b1, {
      area: ops.find((op) => op.id === 'b1').area, z: 3, focal: [0.25, 0.75],
    });
    const undone = history.undo(after);
    assert.deepEqual(undone.section, doc);
    assert.deepEqual(undone.selection, selected);
    assert.equal(history.undo(undone.section), null);
    const redone = history.redo(undone.section);
    assert.deepEqual(redone.section, after);
    assert.deepEqual(redone.selection, selected);
  }
});

test('derived group edit carries the original boxes only on the first changed member and undo unpins', () => {
  const doc = section();
  const derived = derivedPlaces();
  const ops = planGroupMove(doc, 'compact', ids, [2, 20], { derived });
  assert.deepEqual(ops, [
    { ...place('b2', [7, 4, 10, 6], 'compact'), derived },
    place('b1', [4, 1, 6, 3], 'compact'),
  ]);
  assert.notEqual(ops[0].derived, derived);
  assert.deepEqual(planGroupAlign(doc, 'compact', ids, 'right', { derived }), [
    { ...place('b1', [2, 4, 4, 6], 'compact'), derived },
  ]);
  const history = createStack();
  const after = history.gesture(doc, 'Move selected blocks', ops).section;
  assert.deepEqual(validateSection(after), []);
  assert.deepEqual(after.layout.frames.compact.places.b3, derived.b3);
  assert.deepEqual(history.undo(after).section, doc);
  assert.deepEqual(history.redo(doc).section, after);
  assert.deepEqual(derived, derivedPlaces());
});
