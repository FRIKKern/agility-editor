// Use synthetic frame pairs and literal law lists to check per-gesture ranks, then exercise the M1
// sample loop with a fake frame clock. Only the hosted Chrome test measures real presentation times.
import { dragSamples } from '../browser/m1-feel.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, loadSnapshot } from '../judge.mjs';
import { loadFeelLaws, verifyFeelLaws } from './feel-laws.mjs';
import { verifyUndoPlants } from './undo-plants.mjs';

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

test('a clean recorded proof verifies all four laws without mutating its inputs', () => {
  const bundle = cleanBundle();
  const copy = structuredClone(bundle);
  const lawsBefore = structuredClone(laws);
  const ids = ['LAT-1', 'UNDO-1', 'KEY-1', 'SEAM-1'];
  assert.deepEqual(verifyFeelLaws(bundle, laws), ids.map((id) => ({
    id, status: 'pass', measured: id === 'LAT-1' ? { p95: 0, p99: 0 } : 0, threshold: threshold(id), failures: [],
  })));
  assert.deepEqual(bundle, copy);
  assert.deepEqual(laws, lawsBefore);
});

test('LAT-1 catches a late preview and reports its event and percentile budget', () => {
  const result = plant('LAT-1', is('pointer-move'), (e) => { e.present_frame += 2; }, 'p99');
  assert.deepEqual(result.measured, { p95: 0, p99: 2 });
  assert.deepEqual(result.failures, [
    { event_index: 0, gesture_index: 20, metric: 'p99', measured: 2, threshold: threshold('LAT-1').p99 },
  ]);
});

test('LAT-1 computes percentiles per gesture and uses the provided budgets and CPU throttle', () => {
  const bundle = cleanBundle();
  const [first, second] = bundle.trace.events;
  first.present_frame++;
  assert.equal(verifyFeelLaws(bundle, laws)[0].status, 'pass');
  second.present_frame++;
  const [result] = verifyFeelLaws(bundle, laws);
  assert.deepEqual(result.measured, { p95: 1, p99: 1 });
  assert.deepEqual(result.failures.map((f) => [f.metric, f.event_index]), [['p95', 0], ['p95', 1]]);
  const adjusted = structuredClone(laws);
  const latency = adjusted.find((law) => law.id === 'LAT-1');
  latency.threshold.p95++;
  assert.equal(verifyFeelLaws(bundle, adjusted)[0].status, 'pass');
  latency.cpu_throttle++;
  assert.equal(verifyFeelLaws(bundle, adjusted)[0].failures[0].metric, 'cpu_throttle');
});

const failedIds = bundle => verifyFeelLaws(bundle, laws).filter(v => v.status === 'fail').map(v => v.id);

test('one late resize in twenty passes, three fail LAT-1 alone', () => {
  const bundle = cleanBundle(), events = bundle.trace.events;
  const index = events.findIndex(gesture('pointer', 'resize'));
  const moves = events.filter(e => e.type === 'pointer-move' && e.gesture_index === index);
  assert.equal(moves.length, 20);
  assert.deepEqual(threshold('LAT-1'), { p95: 0, p99: 1 });
  moves[0].present_frame++;
  assert.deepEqual(failedIds(bundle), []);
  assert.deepEqual(verifyFeelLaws(bundle, laws)[0].measured, { p95: 0, p99: 1 });
  moves[1].present_frame++;
  moves[2].present_frame++;
  assert.deepEqual(failedIds(bundle), ['LAT-1']);
  assert.deepEqual(verifyFeelLaws(bundle, laws)[0].measured, { p95: 1, p99: 1 });
});

test('M1 records both drags at full length and the larger trace still detects each plant', () => {
  const bundle = cleanBundle(), events = [];
  for (const event of bundle.trace.events) {
    if (event.type === 'pointer-move') continue;
    if (event.type === 'gesture' && event.input === 'pointer') {
      const start = events.length, tracks = [];
      for (const sample of dragSamples(start)) {
        tracks.push(sample.tracks);
        const input_frame = events.length, gesture_index = sample.gesture_index;
        events.push({ type: 'pointer-move', gesture_index, input_frame, present_frame: input_frame + 1 });
      }
      assert.equal(tracks.length, 51, event.action);
      assert.deepEqual(tracks, [...Array(25).fill([1, 0]).flat(), 1]);
      assert.deepEqual(events.slice(start).map(e => e.gesture_index), Array(51).fill(start + 51));
    }
    events.push(event);
  }
  bundle.trace.events = events;
  assert.deepEqual(failedIds(bundle), []);
  const split = structuredClone(bundle), drift = structuredClone(bundle);
  split.trace.events.find(gesture('pointer', 'resize')).undo_steps = 2;
  drift.trace.events.find(is('text-edit')).editing[0].y++;
  assert.deepEqual(failedIds(split), ['UNDO-1']);
  assert.deepEqual(failedIds(drift), ['SEAM-1']);
  const resize = events.findIndex(gesture('pointer', 'resize'));
  const moves = events.filter(e => e.type === 'pointer-move' && e.gesture_index === resize);
  moves[0].present_frame += 2;
  assert.deepEqual(failedIds(bundle), ['LAT-1']);
  assert.deepEqual(verifyFeelLaws(bundle, laws)[0].measured, { p95: 0, p99: 2 });
  moves[0].present_frame--;
  moves[1].present_frame++;
  assert.deepEqual(failedIds(bundle), []);
  moves[2].present_frame++;
  assert.deepEqual(failedIds(bundle), ['LAT-1']);
});

test('LAT-1 rejects an early or unpaired presentation', () => {
  plant('LAT-1', is('pointer-move'), (e) => { e.present_frame = e.input_frame; }, 'present_frame');
  plant('LAT-1', is('pointer-move'), (e) => { e.gesture_index = 21; }, 'pointer-gesture-reference');
});

test('UNDO-1 checks every gesture independently, including zero steps', () => {
  verifyUndoPlants(cleanBundle(), laws);
});

test('UNDO-1 rejects an unchanged batch even when its snapshots are separate objects', () => {
  const bundle = cleanBundle();
  const batch = bundle.trace.events[44];
  assert.equal(batch.input, 'batch');
  // Keep undo and redo exact. An identity check (before === after) would accept this no-op.
  batch.after = structuredClone(batch.before);
  batch.redo = structuredClone(batch.before);
  assert.equal(new Set([batch.before, batch.after, batch.undo, batch.redo]).size, 4);
  const failed = verifyFeelLaws(bundle, laws).filter(v => v.status === 'fail');
  assert.deepEqual(failed, [{
    // Missing evidence fails the law without adding a measured violation.
    id: 'UNDO-1', status: 'fail', measured: 0, threshold: 0,
    failures: [{ event_index: 44, metric: 'committed-change', measured: null, threshold: null }],
  }]);
});

test('UNDO-1 catches an intermediate undo, inexact redo, and a split gesture or batch', () => {
  const move = gesture('pointer', 'move');
  const result = plant('UNDO-1', move, (e) => { e.undo.blocks.title.area[1]++; }, 'undo');
  assert.equal(result.measured, 1);
  assert.deepEqual(result.failures[0].threshold, state(1, 3));
  plant('UNDO-1', move, (e) => { e.redo.blocks.title.z++; }, 'redo');
  plant('UNDO-1', move, (e) => { e.undo_steps++; }, 'undo_steps');
  plant('UNDO-1', gesture('batch'), (e) => { e.op_batches++; }, 'op_batches');
});

test('KEY-1 catches a pointer resize whose keyboard twin stops at a different grid line', () => {
  const bundle = cleanBundle();
  const resize = bundle.trace.events.find(gesture('keyboard', 'resize'));
  resize.after = state(1, 5);
  resize.redo = state(1, 5);
  const failed = verifyFeelLaws(bundle, laws).filter((law) => law.status === 'fail');
  assert.deepEqual(failed.map((law) => law.id), ['KEY-1']);
  assert.deepEqual(failed[0].failures, [
    { event_index: 42, metric: 'missing-keyboard-twin', measured: 1, threshold: 0 },
  ]);
  resize.after = state(1, 4);
  resize.redo = state(1, 4);
  resize.keys[0].shift_key = false;
  assert.ok(verifyFeelLaws(bundle, laws)[2].failures.some((f) => f.event_index === 42));
});

test('KEY-1 catches an out-of-order Tab, temporary eviction to body, and Escape that writes', () => {
  plant('KEY-1', is('tab'), (e) => { e.focus[1] = 'cover'; }, 'tab-focus');
  plant('KEY-1', gesture('keyboard', 'move'), (e) => e.focus.splice(1, 0, 'body'), 'focus-evictions');
  plant('KEY-1', gesture('keyboard', 'move'), (e) => e.focus.splice(1, 0, 'cover'), 'focus-retention');
  plant('KEY-1', is('escape'), (e) => { e.after = e.preview; }, 'cancel-state');
  plant('KEY-1', is('escape'), (e) => { e.undo_steps++; }, 'cancel-undo-steps');
});

test('SEAM-1 catches glyph drift, viewport drift, draft writes and unaccounted conversion loss', () => {
  const result = plant('SEAM-1', is('text-edit'), (e) => { e.editing[0].x += 0.25; }, 'box-drift-px');
  assert.deepEqual(result.failures[0], {
    event_index: 49, metric: 'box-drift-px', measured: 0.25, threshold: 0, phase: 'editing', block: 'glyph:H',
  });
  plant('SEAM-1', is('text-edit'), (e) => e.after.push({ ...e.after[0], block: 'extra' }), 'box-membership');
  plant('SEAM-1', is('text-edit'), (e) => e.after.push(e.after[0]), 'box-samples');
  plant('SEAM-1', is('frame-switch'), (e) => { e.visits[1].boxes[0].y++; }, 'box-drift-px');
  plant('SEAM-1', is('frame-switch'), (e) => { e.visits[1].state.rows++; }, 'frame-switch-state');
  plant('SEAM-1', is('op-loss'), (e) => { e.op.drops = []; }, 'declared-op-drops');
});

test('missing law definitions, wrong revisions, and missing evidence fail closed', () => {
  const clean = cleanBundle();
  assert.ok(verifyFeelLaws(clean, []).every((v) => v.status === 'fail'));
  const wrongRev = { ...clean, trace: { ...clean.trace, rev: 'different' } };
  assert.ok(verifyFeelLaws(wrongRev, laws).every((v) => v.failures[0].metric === 'proof-trace-revision'));
  const empty = { ...clean, trace: { ...clean.trace, events: [] } };
  assert.ok(verifyFeelLaws(empty, laws).every((v) => v.status === 'fail'));
  const missing = { ...clean, trace: { ...clean.trace, events: clean.trace.events.slice(0, -1) } };
  assert.deepEqual(verifyFeelLaws(missing, laws).filter((v) => v.status === 'fail').map((v) => v.id), ['SEAM-1']);
});

// Change one property of a synthetic trace and check the exact fault. Browser capture is separate.
test('LAT-1 counts late frames on resize independently of move', () => {
  const result = plant('LAT-1', e => e.type === 'pointer-move' && e.gesture_index === 42,
    e => { e.present_frame += 2; }, 'p99');
  assert.deepEqual(result.measured, { p95: 0, p99: 2 });
  assert.deepEqual(result.failures, [
    { event_index: 22, gesture_index: 42, metric: 'p99', measured: 2, threshold: 1 },
  ]);
});

test('KEY-1 needs the same starting state even when both gestures reach the same end', () => {
  const bundle = cleanBundle();
  const key = bundle.trace.events[21];
  assert.equal(key.input, 'keyboard');
  key.before = state(1, 3, 'Draft');
  key.undo = state(1, 3, 'Draft');
  const failed = verifyFeelLaws(bundle, laws).filter(v => v.status === 'fail');
  assert.deepEqual(failed, [{
    id: 'KEY-1', status: 'fail', measured: 1, threshold: 0,
    failures: [{ event_index: 20, metric: 'missing-keyboard-twin', measured: 1, threshold: 0 }],
  }]);
});

test('SEAM-1 counts width and height drift separately on entering and leaving text edit', () => {
  for (const phase of ['editing', 'after']) {
    for (const axis of ['w', 'h']) {
      const result = plant('SEAM-1', is('text-edit'), e => {
        e[phase].find(box => box.id === 'glyph:H')[axis] += 0.25;
      }, 'box-drift-px');
      assert.deepEqual(result.failures, [
        { event_index: 49, metric: 'box-drift-px', measured: 0.25, threshold: 0, phase, block: 'glyph:H' },
      ]);
    }
  }
});
