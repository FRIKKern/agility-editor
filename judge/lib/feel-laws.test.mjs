import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyFeelLaws } from './feel-laws.mjs';
import { verifyUndoPlants } from './undo-plants.mjs';
import { cleanBundle, gesture, is, laws, plant, state, threshold } from './feel-trace-fixture.mjs';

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
