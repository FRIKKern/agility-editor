import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshot } from '../../geometry/snapshot.js';
import { createStack } from '../../history/stack.js';
import { validateSection } from '../../model/place.js';
import { dropGroupOps, startGroupMove, updateGroupMove } from './group-move.js';

/** @returns {import('../../model/types.js').Section} */
const section = () => ({
  type: 'section', id: 's1', blocks: ['b2', 'b3', 'b1'].map((id) => ({ type: 'text', id })),
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: {
      wide: { cols: 8, ref: true, places: {
        b1: { area: [2, 2, 4, 4], z: 3 }, b2: { area: [3, 3, 6, 6], focal: [0.25, 0.75] },
      } },
      compact: { cols: 5 },
    },
  },
});

const ids = ['b1', 'b2'];
const point = { x: 150, y: 70 };
const grid = (cols = Array(8).fill(100), left = 0) =>
  snapshot({ left, cols, rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
const press = () => startGroupMove(section(), 'wide', ids, point, grid());
const move = (state, dx, dy, shift = false) => updateGroupMove(state, { x: point.x + dx, y: point.y + dy, shift });
const place = (id, area, frame = 'wide') => ({ op: 'place', section: 's1', frame, id, area });

/** @returns {Record<string, import('../../model/types.js').Place>} */
const derivedPlaces = () => ({
  ...section().layout.frames.wide.places,
  b3: { area: [7, 1, 8, 6] },
});

test('one snapped translation preserves member sizes, offsets, overlap and reading order', () => {
  const start = press();
  assert.deepEqual(start.orig, [2, 2, 6, 6]);
  assert.deepEqual(start.ghost, { x: 120, y: 50, width: 460, height: 190 });
  assert.deepEqual(start.members.map(({ id, offset }) => [id, offset]), [
    ['b2', [1, 1, 4, 4]], ['b1', [0, 0, 2, 2]],
  ]);
  const next = move(start, 240, 100);
  assert.deepEqual(next.target, [4, 4, 8, 8]);
  assert.deepEqual(next.ghost, { x: 360, y: 150, width: 460, height: 190 });
  assert.deepEqual(next.members.map(({ ghost }) => ghost), [
    { x: 480, y: 200, width: 340, height: 140 },
    { x: 360, y: 150, width: 220, height: 90 },
  ]);
  assert.deepEqual(dropGroupOps(next), [place('b2', [5, 5, 8, 8]), place('b1', [4, 4, 6, 6])]);
  assert.deepEqual(start.target, [2, 2, 6, 6]);
});

test('the group clamps at both side walls and the top without squeezing its members', () => {
  const start = press();
  const left = move(start, -1000, -1000);
  const right = move(left, 1000, -1000);
  assert.deepEqual([left.target, right.target], [[1, 1, 5, 5], [1, 5, 5, 9]]);
  assert.deepEqual(dropGroupOps(left), [place('b2', [2, 2, 5, 5]), place('b1', [1, 1, 3, 3])]);
  assert.deepEqual(dropGroupOps(right), [place('b2', [2, 6, 5, 9]), place('b1', [1, 5, 3, 7])]);
  assert.deepEqual(left.ghost, { x: 0, y: 0, width: 460, height: 190 });
  assert.deepEqual(right.ghost, { x: 480, y: 0, width: 460, height: 190 });
  assert.deepEqual(move(start, 0, 1000).target, [22, 2, 26, 6]);
});

test('the leading group edge snaps on measured tracks and rows snap on pitch', () => {
  const uneven = grid([60, 80, 100, 90, 70, 50, 130, 100], 40);
  const start = startGroupMove(section(), 'wide', ids, point, uneven);
  assert.deepEqual(move(start, 44, 29).target, start.orig);
  const next = move(start, 45, 30);
  assert.deepEqual(next.target, [3, 3, 7, 7]);
  assert.deepEqual(next.ghost, { x: 220, y: 100, width: 370, height: 190 });
  assert.deepEqual(move(start, -40, 0).target, start.orig);
  assert.deepEqual(move(start, -41, 0).target, [2, 1, 6, 5]);
});

test('Shift locks the lesser axis from the original press and releasing it restores free movement', () => {
  const start = press();
  const sideways = move(start, 120, 80, true);
  const down = move(sideways, 90, 150, true);
  assert.deepEqual([sideways.axis, sideways.target], ['rows', [2, 3, 6, 7]]);
  assert.deepEqual([down.axis, down.target], ['cols', [5, 2, 9, 6]]);
  const free = move(down, 90, 150);
  assert.deepEqual([free.axis, free.target], [null, [5, 3, 9, 7]]);
});

test('a zero effective delta drops nothing, including after returning to the press or hitting a wall', () => {
  const start = press();
  assert.deepEqual(dropGroupOps(start), []);
  assert.deepEqual(dropGroupOps(move(move(start, 120, 50), 10, -10)), []);
  const derived = startGroupMove(section(), 'compact', ids, point, grid(Array(5).fill(100)), {
    derived: derivedPlaces(),
  });
  assert.deepEqual(dropGroupOps(move(derived, 1000, 0)), []);
});

test('an empty, duplicate, missing, unplaced, or invalid member refuses the whole gesture', () => {
  const doc = section();
  for (const selection of [[], ['b1', 'b1'], ['b1', 'missing'], ['b1', 'b3']]) {
    assert.equal(startGroupMove(doc, 'wide', selection, point, grid()), null);
  }
  assert.equal(startGroupMove(doc, 'missing', ids, point, grid()), null);
  assert.equal(startGroupMove(doc, 'compact', ids, point, grid()), null);
  const places = doc.layout.frames.wide.places;
  for (const area of [[3, 3, 3, 6], [3, 3, 6, 10], [0, 3, 6, 6], [3, 3, 6, 6.5], Array(4)]) {
    places.b2.area = /** @type {import('../../model/types.js').Area} */ (area);
    assert.equal(startGroupMove(doc, 'wide', ids, point, grid(), { derived: derivedPlaces() }), null);
  }
  const derived = derivedPlaces();
  derived.b3.area[3] = 7;
  assert.equal(startGroupMove(doc, 'compact', ids, point, grid(), { derived }), null);
});

test('gesture states detach and freeze their inputs, and returned ops own their data', () => {
  const doc = section(), measured = grid(), selected = [...ids], pointer = { ...point }, derived = derivedPlaces();
  const start = startGroupMove(doc, 'compact', selected, pointer, measured, { derived });
  const pinned = startGroupMove(doc, 'wide', selected, pointer, measured);
  doc.layout.frames.wide.places.b1.area[0] = 8;
  derived.b1.area[0] = 9;
  derived.b2.focal[0] = 1;
  measured.colStart[4] = 5000;
  selected.length = 0;
  pointer.y = 5000;
  assert.deepEqual(pinned.members[1].target, [2, 2, 4, 4]);
  const next = move(start, 0, 100);
  for (const value of [start, next, start.orig, next.ghost, next.members, next.members[0], next.members[0].offset,
    next.members[0].target, next.members[0].ghost, start.grid, start.grid.colStart, start.derived.b2.focal]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.deepEqual(next.ghost, { x: 120, y: 150, width: 460, height: 190 });
  const ops = dropGroupOps(next);
  assert.deepEqual(ops[0].derived, derivedPlaces());
  ops[0].area[0] = 99;
  ops[0].derived.b2.focal[0] = 1;
  assert.deepEqual(dropGroupOps(next), [
    { ...place('b2', [5, 3, 8, 6], 'compact'), derived: derivedPlaces() },
    place('b1', [4, 2, 6, 4], 'compact'),
  ]);
});

test('one history step moves all members and restores pinned and derived frames on undo and redo', () => {
  for (const frame of ['wide', 'compact']) {
    const doc = section();
    const derived = derivedPlaces();
    const start = startGroupMove(doc, frame, ids, point, grid(Array(doc.layout.frames[frame].cols).fill(100)), {
      derived,
    });
    const ops = dropGroupOps(move(start, 0, 100));
    assert.deepEqual(ops, [
      { ...place('b2', [5, 3, 8, 6], frame), ...(frame === 'compact' && { derived }) },
      place('b1', [4, 2, 6, 4], frame),
    ]);
    const history = createStack();
    const selection = { section: doc.id, ids: ['b2', 'b1'] };
    const after = history.gesture(doc, 'Move selected blocks', ops, { before: selection, after: selection }).section;
    assert.deepEqual(validateSection(after), []);
    assert.deepEqual(after.blocks, doc.blocks);
    assert.deepEqual(after.layout.frames[frame].places.b2.focal, [0.25, 0.75]);
    assert.equal(after.layout.frames[frame].places.b1.z, 3);
    if (frame === 'compact') assert.deepEqual(after.layout.frames.compact.places.b3, derived.b3);
    assert.equal(history.steps().length, 1);
    const undone = history.undo(after);
    assert.deepEqual(undone.section, doc);
    assert.deepEqual(undone.selection, selection);
    assert.equal(history.undo(undone.section), null);
    assert.deepEqual(history.redo(undone.section).section, after);
    assert.deepEqual(doc, section());
  }
});
