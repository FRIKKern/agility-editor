import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack } from './stack.js';
import { planAlignMiddle, planCompactStep, planLayerStep } from '../ops/selection-ops.js';

/** @type {import('../model/types.js').Section} */
const section = {
  id: 'gallery', type: 'section', blocks: ['leaf', 'hill', 'sky'].map(id => ({ id, type: 'figure' })),
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.s' }, relations: [],
    frames: {
      wide: { cols: 24, ref: true },
      compact: { cols: 8, places: {
        leaf: { area: [6, 4, 10, 7], z: 8, focal: [0.4, 0.9] },
        hill: { area: [12, 1, 15, 9], z: -1 },
        sky: { area: [1, 1, 4, 9], z: 2 },
      } },
    },
  },
};

function apply(ops) {
  const history = createStack();
  const edited = history.gesture(section, 'Arrange', ops).section;
  assert.deepEqual(edited.blocks, section.blocks);
  assert.deepEqual(edited.layout.frames.wide, section.layout.frames.wide);
  assert.deepEqual(history.undo(edited).section, section);
  assert.deepEqual(history.redo(section).section, edited);
  return edited.layout.frames.compact.places;
}

test('layer steps exchange neighboring z values, not adjacent children or rows', () => {
  const places = apply(planLayerStep(section, 'compact', 'sky', 'forward'));
  assert.deepEqual(places.leaf, { ...section.layout.frames.compact.places.leaf, z: 2 });
  assert.equal(places.sky.z, 8);
  assert.equal(places.hill.z, -1);
  assert.deepEqual(planLayerStep(section, 'compact', 'hill', 'backward'), []);
  assert.deepEqual(planLayerStep(section, 'compact', 'missing', 'forward'), []);
});

test('compact steps trade vertical slots, preserving gap, spans and metadata', () => {
  const places = apply(planCompactStep(section, 'leaf', 'up'));
  assert.deepEqual(places.leaf, { area: [1, 4, 5, 7], z: 8, focal: [0.4, 0.9] });
  assert.deepEqual(places.sky.area, [7, 1, 10, 9]);
  assert.deepEqual(places, apply(planCompactStep(section, 'sky', 'down')));
  assert.deepEqual(planCompactStep(section, 'sky', 'up'), []);
  assert.deepEqual(planCompactStep(section, 'hill', 'down'), []);
});

test('middle alignment rounds half lines down the page without resizing', () => {
  const places = apply(planAlignMiddle(section, 'compact', ['leaf', 'sky']));
  assert.deepEqual(places.leaf.area, [4, 4, 8, 7]);
  assert.deepEqual(places.sky.area, [4, 1, 7, 9]);
  assert.deepEqual(planAlignMiddle(section, 'compact', ['leaf', 'missing']), []);
});

test('forward and backward step across implicit and tied layers in source order, with exact undo and redo', () => {
  const base = structuredClone(section);
  const ids = ['rear', 'leaf', 'hill', 'sky', 'top', 'front'];
  base.blocks = ids.map(id => ({ id, type: 'figure' }));
  const levels = [-2, undefined, 0, undefined, 1, 1];
  // Placement insertion order is deliberately opposite to reading order.
  base.layout.frames.compact.places = Object.fromEntries(ids.map((id, index) => {
    const z = levels[index];
    return [id, { area: [2, 1, 4, 7], focal: [0.2, 0.6], ...(z !== undefined && { z }) }];
  }).reverse());
  const paint = (value) => {
    const places = value.layout.frames.compact.places;
    return value.blocks.map(block => block.id).sort((a, b) => (places[a].z ?? 0) - (places[b].z ?? 0));
  };
  for (const direction of ['forward', 'backward']) {
    const step = direction === 'forward' ? 1 : -1;
    for (const [from, id] of ids.entries()) {
      const to = from + step;
      const ops = planLayerStep(base, 'compact', id, direction);
      if (!ids[to]) { assert.deepEqual(ops, []); continue; }
      const expected = [...ids];
      [expected[from], expected[to]] = [expected[to], expected[from]];
      const history = createStack();
      const moved = history.gesture(base, 'Layer', ops).section;
      assert.deepEqual(paint(moved), expected);
      assert.deepEqual(moved.blocks, base.blocks);
      assert.deepEqual(moved.layout.frames.wide, base.layout.frames.wide);
      for (const place of Object.values(moved.layout.frames.compact.places)) {
        assert.deepEqual(place.area, [2, 1, 4, 7]);
        assert.deepEqual(place.focal, [0.2, 0.6]);
      }
      assert.equal(history.steps().length, 1);
      const restored = history.undo(moved).section;
      assert.deepEqual(restored, base);
      assert.deepEqual(history.redo(restored).section, moved);
      const reverse = planLayerStep(moved, 'compact', id, step === 1 ? 'backward' : 'forward');
      assert.deepEqual(paint(history.gesture(moved, 'Reverse', reverse).section), ids);
    }
  }
});

test('tied model-valid integers beyond MAX_SAFE_INTEGER renumber densely with exact undo and redo', () => {
  const big = 9007199254740992;
  const base = structuredClone(section);
  base.blocks = [{ id: 'leaf', type: 'figure' }, { id: 'sky', type: 'figure' }];
  base.layout.frames.compact.places = {
    leaf: { area: [2, 1, 4, 7], z: big },
    sky: { area: [2, 1, 4, 7], z: big },
  };
  const ops = planLayerStep(base, 'compact', 'leaf', 'forward');
  assert.ok(ops.length > 0);
  const history = createStack();
  const moved = history.gesture(base, 'Layer', ops).section;
  const { leaf, sky } = moved.layout.frames.compact.places;
  assert.equal(sky.z < leaf.z, true);
  assert.equal(Number.isSafeInteger(sky.z) && Number.isSafeInteger(leaf.z), true);
  const restored = history.undo(moved).section;
  assert.deepEqual(restored, base);
  assert.deepEqual(history.redo(restored).section, moved);
});
