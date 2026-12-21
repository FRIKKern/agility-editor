// Use synthetic frame pairs and literal law lists to check per-gesture ranks, then exercise the M1
// sample loop with a fake frame clock. Only the hosted Chrome test measures real presentation times.
import { dragSamples } from '../browser/m1-feel.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyFeelLaws } from './feel-laws.mjs';
import { cleanBundle, gesture, is, laws, plant, threshold } from './feel-trace-fixture.mjs';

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

test('LAT-1 counts late frames on resize independently of move', () => {
  const result = plant('LAT-1', e => e.type === 'pointer-move' && e.gesture_index === 42,
    e => { e.present_frame += 2; }, 'p99');
  assert.deepEqual(result.measured, { p95: 0, p99: 2 });
  assert.deepEqual(result.failures, [
    { event_index: 22, gesture_index: 42, metric: 'p99', measured: 2, threshold: 1 },
  ]);
});
