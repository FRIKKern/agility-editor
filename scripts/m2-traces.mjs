import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshot } from '../src/geometry/snapshot.js';
import { fluidTraces, gateFiles } from './lib/m2-fluid.mjs';
import { replay } from './lib/m2-replay.mjs';

const before = { rows: 12, blocks: {
  title: { area: [2, 3, 4, 9], z: 4 },
  photo: { area: [6, 5, 10, 13], z: 1, focal: [0.6, 0.4] },
} };
const recording = {
  layout: 'desktop', section: { id: 'poster' }, content: { title: { type: 'heading' }, photo: { type: 'figure' } },
  nativeGrid: snapshot({ left: 16, cols: Array(24).fill(32), rows: Array(12).fill(24), columnGap: 8, rowGap: 8 }),
  before, undo: { steps: 1, restored: true, afterUndo: before },
};
const agility = [
  {
    ...recording, id: 'Agility: Shift constrains a diagonal drag',
    gesture: { kind: 'drag', target: 'title', grab: [0.25, 0.75], by: { cols: 4, rows: 2 }, shift: true },
    after: { rows: 12, blocks: { ...before.blocks, title: { area: [2, 7, 4, 13], z: 4 } } },
  },
  {
    ...recording, id: 'Agility: Alt mirrors a resize around a focal image',
    gesture: { kind: 'resize', target: 'photo', handle: 'se', by: { cols: 2, rows: 1 }, alt: true },
    after: { rows: 12, blocks: { ...before.blocks, photo: { area: [5, 3, 11, 15], z: 1, focal: [0.6, 0.4] } } },
  },
];

const fluid = fluidTraces();

test('M2.1: 23 Fluid + 2 Agility traces replay', async context => {
  assert.equal(agility.length, 2);
  const passed = new Set();
  for (const trace of [...fluid, ...agility]) {
    await context.test(trace.id, () => {
      replay(trace);
      passed.add(trace.id);
    });
  }
  assert.equal(passed.size, 25, '25 distinct successful replays required');
});

test('M2.1 rejects a corrupted drop even when its undo is intact', () => {
  const fault = structuredClone(fluid[0]);
  fault.after.blocks[fault.gesture.target].area[2] += 1;
  assert.throws(() => replay(fault), { code: 'ERR_ASSERTION', message: /drop placements/ });
});

test('M2.1 rejects empty, truncated and duplicate trace sets', () => {
  const names = fluid.map(trace => `${trace.id}.json`);
  assert.throws(() => gateFiles([]), /expected all active/);
  assert.throws(() => gateFiles(names.slice(1)), /expected all active/);
  assert.throws(() => gateFiles([...names.slice(1), names[1]]), /duplicate Fluid trace/);
});
