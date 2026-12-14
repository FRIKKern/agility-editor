import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack } from './stack.js';
import { planAlignMiddle, planCompactStep, planLayerStep } from '../ops/selection-ops.js';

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
