// Plant one fault at a time in independent JSON snapshots of the synthetic M1 trace. The event
// positions, areas, words and verdicts below are literal expectations, independent of the scorer.
// This checks the judge's decisions. The browser proof covers the editor's actual history stack.
import assert from 'node:assert/strict';
import { verifyFeelLaws } from './feel-laws.mjs';

const gestures = /** @type {const} */ ([
  [20, 'pointer', 'move', [1, 2, 3, 4], 'Home'],
  [21, 'keyboard', 'move', [1, 2, 3, 4], 'Home'],
  [42, 'pointer', 'resize', [1, 1, 3, 4], 'Home'],
  [43, 'keyboard', 'resize', [1, 1, 3, 4], 'Home'],
  [44, 'batch', undefined, [1, 1, 3, 3], 'Welcome'],
]);

const snapshot = (area, text) => ({
  rows: 3, blocks: { title: { area, z: 1, text } }, reading_order: ['title'],
});

export function verifyUndoPlants(bundle, laws) {
  const { events } = bundle.trace;
  const recorded = events.flatMap((e, i) => e.type === 'gesture' ? [[i, e.input, e.action]] : []);
  assert.deepEqual(recorded, gestures.map(row => row.slice(0, 3)));
  for (const [index, input, action, area, text] of gestures) {
    const event = events[index];
    const before = snapshot([1, 1, 3, 3], 'Home'), after = snapshot(area, text);
    const label = [input, action].filter(Boolean).join(' ');
    const states = /** @type {const} */ ([['undo', 'before', before], ['redo', 'after', after]]);
    for (const [key, target, expected] of states) {
      assert.deepEqual(event[target], expected, label);
      assert.deepEqual(event[key], expected, label);
      assert.notStrictEqual(event[key], event[target], label);
      assert.notStrictEqual(event[key].blocks.title.area, event[target].blocks.title.area, label);
    }
    const faults = /** @type {const} */ ([
      ['undo_steps', 0, 1], ['undo_steps', 2, 1], ['op_batches', 0, 1], ['op_batches', 2, 1],
      ['undo', after, before], ['redo', before, after],
    ]);
    for (const [metric, measured, threshold] of faults) {
      const planted = structuredClone(bundle);
      planted.trace.events[index][metric] = structuredClone(measured);
      const failed = verifyFeelLaws(planted, laws).filter(v => v.status === 'fail');
      assert.deepEqual(failed, [{
        id: 'UNDO-1', status: 'fail', measured: 1, threshold: 0,
        failures: [{ event_index: index, metric, measured, threshold }],
      }], label + ' ' + metric);
    }
  }
}
