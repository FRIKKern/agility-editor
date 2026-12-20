import assert from 'node:assert/strict';
import { judge, loadSnapshot } from '../judge.mjs';
import { loadFeelLaws, verifyFeelLaws } from './feel-laws.mjs';

const laws = loadFeelLaws();
const threshold = (id) => laws.find((law) => law.id === id).threshold;
const proofFile = new URL('../mutations/clean/snapshot.json', import.meta.url);
const state = (left, right, text = 'Home') =>
  ({ rows: 3, blocks: { title: { area: [1, left, 3, right], z: 1, text } }, reading_order: ['title'] });

function cleanBundle() {
  const proof = judge(loadSnapshot(proofFile));
  assert.equal(proof.status, 'pass');
  const events = [];
  const before = state(1, 3);
  for (const [action, after] of [['move', state(2, 4)], ['resize', state(1, 4)]]) {
    const gesture_index = events.length + 20;
    for (let input_frame = 0; input_frame < 20; input_frame++) {
      events.push({ type: 'pointer-move', gesture_index, input_frame, present_frame: input_frame + 1 });
    }
    const gesture = { type: 'gesture', action, before, after, undo: before, redo: after, undo_steps: 1, op_batches: 1 };
    events.push({ ...gesture, input: 'pointer' });
    events.push({
      ...gesture, input: 'keyboard', keys: [{ key: 'ArrowRight', shift_key: action === 'resize' }],
      focus: ['title', 'title'],
    });
  }
  const after = state(1, 3, 'Welcome');
  events.push({
    type: 'gesture', input: 'batch', before, after, undo: before, redo: after, undo_steps: 1, op_batches: 1,
  });
  events.push({ type: 'tab', shift_key: false, focus: ['canvas', 'title'], selected: 'title' });
  events.push({ type: 'tab', shift_key: false, focus: ['title', 'cover'], selected: 'cover' });
  events.push({ type: 'tab', shift_key: true, focus: ['cover', 'title'], selected: 'title' });
  events.push({
    type: 'escape', before, preview: state(2, 4), after: before, undo_steps: 0, op_batches: 0,
    focus: ['title', 'title', 'title'],
  });
  const glyph = { id: 'glyph:H', x: 20, y: 30, w: 9, h: 12 };
  const boxes = [...proof.boxes.desktop[1280], glyph];
  events.push({ type: 'text-edit', before: boxes, editing: [...boxes].reverse(), after: boxes });
  events.push({
    type: 'frame-switch',
    visits: [['desktop', 1280], ['phone', 320], ['desktop', 1280]].map(([frame, width]) =>
      ({ frame, width, boxes: proof.boxes[frame][width], state: before, undo_depth: 0 })),
  });
  events.push({ type: 'op-loss', op: { op: 'turn-into', drops: ['subtitle'] }, lost: ['subtitle'] });
  const { doc_id, rev } = proof;
  const { cpu_throttle } = laws.find((law) => law.id === 'LAT-1');
  return { proof, trace: { doc_id, rev, cpu_throttle, events: events.map((event) => clone(event)) } };
}

function clone(value) {
  // A trace records separate JSON snapshots, including when a state repeats.
  return JSON.parse(JSON.stringify(value));
}

function plant(id, select, edit, expected) {
  const bundle = cleanBundle();
  const index = bundle.trace.events.findIndex(select);
  assert.ok(index >= 0, 'the plant has a trace event to change');
  edit(bundle.trace.events[index]);
  const failed = verifyFeelLaws(bundle, laws).filter((law) => law.status === 'fail');
  assert.deepEqual(failed.map((law) => law.id), [id]);
  assert.ok(failed[0].failures.some((f) => f.event_index === index && f.metric === expected));
  return failed[0];
}

const is = (type) => (event) => event.type === type;
const gesture = (input, action) => (e) => e.type === 'gesture' && e.input === input && (!action || e.action === action);

export { cleanBundle, gesture, is, laws, plant, state, threshold };
