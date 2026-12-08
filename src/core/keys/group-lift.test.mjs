import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from '../../history/stack.js';
import { applyOp } from '../../ops/place.js';
import { planGroupMove } from '../selection.js';
import { createGroupKeyLift, groupPlaceOps } from './group-lift.js';

/** @returns {import('../../model/types.js').Section} */
const fresh = () => ({
  type: 'section',
  id: 's1',
  blocks: ['first', 'second', 'spare', 'unplaced'].map((id) => ({ type: 'text', id })),
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        ref: true,
        cols: 8,
        places: {
          first: { area: [2, 2, 4, 5], z: 2, focal: [0.25, 0.75] },
          second: { area: [5, 6, 8, 8] },
          spare: { area: [9, 1, 10, 9] },
        },
      },
      compact: { cols: 5 },
    },
    relations: [],
  },
});

/** @returns {Record<string, import('../../model/types.js').Place>} */
const compactPlaces = () => ({
  first: { area: [2, 1, 4, 3], z: 2 },
  second: { area: [5, 4, 8, 6] },
  spare: { area: [9, 1, 10, 6] },
});
const wide = { frame: 'wide', ids: ['first', 'second'] };
const compact = { ...wide, frame: 'compact' };
const key = (key) => ({ key });
const areas = (section) => wide.ids.map((id) => section.layout.frames.wide.places[id].area);

test('a direct arrow commits the same atomic group move as the shared planner', () => {
  const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history });
  const ops = groupPlaceOps(start, wide, key('ArrowRight'));
  assert.deepEqual(ops, planGroupMove(start, 'wide', wide.ids, [0, 1]));
  const moved = keys.press(start, wide, key('ArrowRight'));
  assert.equal(moved.handled, true);
  assert.deepEqual(moved.ops, ops);
  assert.deepEqual(areas(moved.section), [[2, 3, 4, 6], [5, 7, 8, 9]]);
  assert.deepEqual(moved.section.layout.frames.wide.places.first, {
    ...start.layout.frames.wide.places.first, area: [2, 3, 4, 6],
  });
  assert.deepEqual(moved.section.layout.frames.wide.places.spare, start.layout.frames.wide.places.spare);
  assert.equal(history.steps().length, 1);
  assert.deepEqual(history.undo(moved.section).section, start);
  assert.deepEqual(start, fresh());
});

for (const dropKey of [' ', 'Enter']) {
  test(`a lifted run dropped with ${dropKey === ' ' ? 'Space' : dropKey} takes one undo step`, () => {
    const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history });
    assert.equal(keys.press(start, wide, key(' ')).signal, 'lift');
    assert.deepEqual(keys.lifted(), wide);
    const held = keys.lifted();
    held.ids.pop();
    assert.deepEqual(keys.lifted(), wide);

    let preview = start;
    for (const arrow of ['ArrowDown', 'ArrowRight', 'ArrowRight', 'ArrowDown']) {
      const nudged = keys.press(preview, wide, key(arrow));
      assert.deepEqual(nudged.steps, []);
      assert.deepEqual(history.steps(), []);
      assert.equal(history.isOpen(), false);
      preview = nudged.section;
    }
    assert.deepEqual(areas(preview), [[4, 3, 6, 6], [7, 7, 10, 9]]);
    const dropped = keys.press(preview, wide, key(dropKey));
    assert.equal(dropped.signal, 'drop');
    assert.deepEqual(dropped.section, preview);
    assert.equal(keys.lifted(), null);
    assert.equal(dropped.ops.length, 2);
    assert.equal(dropped.steps.length, 1);
    assert.deepEqual(history.steps(), dropped.steps);
    const selection = { section: start.id, ids: wide.ids };
    const undone = history.undo(dropped.section);
    assert.deepEqual(undone.section, start);
    assert.deepEqual(undone.selection, selection);
    assert.equal(history.undo(undone.section), null);
    const redone = history.redo(undone.section);
    assert.deepEqual(redone.section, dropped.section);
    assert.deepEqual(redone.selection, selection);
  });
}

test('Escape restores the exact pre-lift section with no history step', () => {
  const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history, boxes: compactPlaces });
  keys.press(start, compact, key(' '));
  const preview = keys.press(start, compact, key('ArrowDown')).section;
  assert.ok(preview.layout.frames.compact.places);
  const canceled = keys.press(preview, compact, key('Escape'));
  assert.equal(canceled.signal, 'cancel');
  assert.equal(canceled.section, start);
  assert.deepEqual(canceled.section, fresh());
  assert.deepEqual(canceled.ops, []);
  assert.deepEqual(history.steps(), []);
  assert.equal(history.isOpen(), false);
  assert.equal(keys.lifted(), null);
});

test('the left, right and top walls stop the whole group after a shared translation', () => {
  const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history });
  for (const [arrow, wanted] of [
    ['ArrowLeft', [[2, 1, 4, 4], [5, 5, 8, 7]]],
    ['ArrowRight', [[2, 3, 4, 6], [5, 7, 8, 9]]],
    ['ArrowUp', [[1, 2, 3, 5], [4, 6, 7, 8]]],
  ]) {
    const moved = keys.press(start, wide, key(arrow)).section;
    assert.deepEqual(areas(moved), wanted);
    const blocked = keys.press(moved, wide, key(arrow));
    assert.equal(blocked.section, moved);
    assert.deepEqual(blocked.ops, []);
    assert.deepEqual(blocked.steps, []);
  }
  assert.equal(history.steps().length, 3);
});

test('the first op pins a derived frame from its original boxes and undo unpins it', () => {
  const start = fresh(), history = createStack(), derived = compactPlaces();
  let resolutions = 0;
  const keys = createGroupKeyLift({ history, boxes: () => { resolutions += 1; return derived; } });
  keys.press(start, compact, key(' '));
  const first = keys.press(start, compact, key('ArrowDown'));
  const second = keys.press(first.section, compact, key('ArrowDown'));
  const dropped = keys.press(second.section, compact, key('Enter'));
  assert.equal(resolutions, 1);
  assert.deepEqual(dropped.ops[0].derived, derived);
  assert.notEqual(dropped.ops[0].derived, derived);
  assert.equal(Object.hasOwn(dropped.ops[1], 'derived'), false);
  assert.deepEqual(dropped.section.layout.frames.compact.places, {
    first: { area: [4, 1, 6, 3], z: 2 }, second: { area: [7, 4, 10, 6] }, spare: derived.spare,
  });
  assert.deepEqual(dropped.section, second.section);
  const undone = history.undo(dropped.section);
  assert.deepEqual(undone.section, start);
  assert.deepEqual(history.redo(undone.section).section, dropped.section);
});

test('empty or invalid selections and non-arrow inputs yield no partial moves', () => {
  const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history });
  for (const target of [null, { ...wide, ids: [] }, { ...wide, ids: ['first', 'missing'] },
    { ...wide, ids: ['first', 'unplaced'] }, { ...wide, frame: 'missing' }, compact]) {
    assert.deepEqual(groupPlaceOps(start, target, key('ArrowDown')), []);
    assert.equal(keys.press(start, target, key('ArrowDown')).section, start);
    assert.equal(keys.press(start, target, key(' ')).handled, false);
    assert.equal(keys.lifted(), null);
  }
  assert.deepEqual(groupPlaceOps(start, wide, key('Enter')), []);
  assert.deepEqual(groupPlaceOps(start, wide, key('constructor')), []);
  assert.deepEqual(history.steps(), []);
});

test('dropping after opposite nudges restores the original derived frame without an undo step', () => {
  const start = fresh(), history = createStack(), keys = createGroupKeyLift({ history, boxes: compactPlaces });
  keys.press(start, compact, key(' '));
  const down = keys.press(start, compact, key('ArrowDown')).section;
  const back = keys.press(down, compact, key('ArrowUp')).section;
  const dropped = keys.press(back, compact, key('Enter'));
  assert.equal(dropped.signal, 'drop');
  assert.equal(dropped.section, start);
  assert.deepEqual(history.steps(), []);
});

test('a refused preview batch leaves the lift ready to retry from its previous section', () => {
  const history = createStack(), start = fresh();
  let refuse = true;
  const keys = createGroupKeyLift({ history, apply(section, op) {
    if (refuse && op.op === 'place' && op.id === 'second') throw new Error('second placement refused');
    return applyOp(section, op);
  } });
  keys.press(start, wide, key(' '));
  assert.throws(() => keys.press(start, wide, key('ArrowDown')), /second placement refused/);
  assert.deepEqual(start, fresh());
  assert.deepEqual(history.steps(), []);
  refuse = false;
  const preview = keys.press(start, wide, key('ArrowDown')).section;
  assert.deepEqual(keys.press(preview, wide, key('Enter')).section, preview);
  assert.equal(history.steps().length, 1);
});
