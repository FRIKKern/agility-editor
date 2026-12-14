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

test('FE:T0009 Shift locks the corner ratio while the same free pull follows the pointer', () => {
  const trace = fluid.find(item => item.id.startsWith('T0009-'));
  assert.equal(trace.gesture.shift, true);
  const plain = fluid.find(item => item.id.startsWith('T0008-'));
  assert.deepEqual(trace.before, plain.before);
  assert.deepEqual(trace.gesture, { ...plain.gesture, shift: true });
  const id = trace.gesture.target;
  const locked = replay(trace).layout.frames.wide.places[id].area;
  const free = replay(plain).layout.frames.wide.places[id].area;
  assert.equal(locked[3], free[3]);
  assert.notEqual(locked[2], free[2]);
  const vertical = structuredClone(trace);
  vertical.gesture.by.rows += 1;
  assert.throws(() => replay(vertical), { code: 'ERR_ASSERTION', message: /drop placements/ });
});

test('FE:T0024 Alt keeps the original and places a new copy at the plain drag destination', () => {
  const trace = fluid.find(item => item.id.startsWith('T0024-'));
  assert.equal(trace.gesture.alt, true);
  const plain = structuredClone(trace);
  delete plain.gesture.alt;
  const moved = replay(plain);
  const copied = replay(trace);
  const id = trace.gesture.target;
  const places = copied.layout.frames.wide.places;
  assert.deepEqual(places[id], trace.before.blocks[id]);
  assert.notDeepEqual(places[id], moved.layout.frames.wide.places[id]);
  assert.equal(copied.blocks.length, moved.blocks.length + 1);
  const fresh = copied.blocks.filter(block => !Object.hasOwn(trace.before.blocks, block.id));
  assert.equal(fresh.length, 1);
  const copy = places[fresh[0].id];
  assert.deepEqual(copy.area, moved.layout.frames.wide.places[id].area);
  assert.ok(Object.values(trace.before.blocks).every(place => copy.z > (place.z ?? 0)));
});

test('M2.1 rejects changed drop and undo placements for each recorded modifier', () => {
  const modified = fluid.filter(trace => trace.gesture.shift || trace.gesture.alt);
  assert.equal(modified.length, 2);
  for (const trace of modified) {
    for (const phase of ['drop', 'undo']) {
      const fault = structuredClone(trace);
      const state = phase === 'drop' ? fault.after : fault.undo.afterUndo;
      state.blocks[fault.gesture.target].area[2]++;
      assert.throws(() => replay(fault), { code: 'ERR_ASSERTION', message: new RegExp(phase + ' placements') });
    }
  }
});
