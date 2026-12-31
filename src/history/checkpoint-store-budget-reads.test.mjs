// A store saveCheckpoint returns reads back from its own JSON within the same budget createCheckpointStore spends,
// whether it holds one snapshot near the budget or many that add up to it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckpointStore, loadCheckpoint, saveCheckpoint } from './checkpoint-store.js';
import { STEPS, costOf, newReader } from './checkpoint-store-read.js';

/** @typedef {import('./checkpoint-store.js').Store} Store */
const OVER = new RegExp(`^TypeError: store: a saved store must read back within ${STEPS} values$`);

/** @param {unknown} meta @param {string} [docId] */
const stageOne = (meta, docId = 'story') => ({
  stage: 1, docId, doc: { type: 'page', blocks: [], meta }, schema: { type: 'page', fields: [] }, values: {},
});
/** @param {string} base @param {number} n */
const stageTwo = (base, n) => ({ stage: 2, base, overlays: { web: { candidate: { nodes: Array(n).fill(1) },
  translation: { ok: true, violations: [] }, comparison: { decision: 'use-stage-2' }, decision: 'use-stage-2' } } });

/** Reads `store` back from its JSON, as a caller that kept it would. @param {Store} store @param {string} id */
function readsBack(store, id) {
  const back = createCheckpointStore(JSON.parse(JSON.stringify(store)));
  assert.deepEqual(loadCheckpoint(back, id), loadCheckpoint(store, id));
}

test('what costOf counts is what a reader spends, shared values and empty lists included', () => {
  /** @type {Record<string, unknown>} */ const shared = { a: [1, { b: 'c' }], d: [], e: {} };
  shared.f = shared.a;
  for (const value of [1, 'x', null, [], {}, [[], [[]]], shared, stageOne(Array(1000).fill([shared]))]) {
    const reader = newReader(), copy = reader.copy(value, 'value');
    assert.equal(costOf(copy), reader.spent());
  }
});

test('one snapshot near the budget saves only when its store reads back', () => {
  const base = saveCheckpoint(createCheckpointStore(), stageOne(1));
  let saved = 0, refused = 0;
  for (let n = 333290; n <= 333305; n++) {
    /** @type {{ store: Store, id: string } | null} */ let got = null;
    try {
      got = saveCheckpoint(base.store, stageTwo(base.id, n));
    } catch (error) {
      assert.match(String(error), OVER);
      refused++;
    }
    if (got === null) continue;
    saved++;
    readsBack(got.store, got.id);
  }
  assert.ok(saved > 0 && refused > 0, `${saved} saved, ${refused} refused`);
});

test('snapshots that add up past the budget stop at the save that would cross it', () => {
  let store = createCheckpointStore(), saved = 0;
  for (let i = 0; i < 7; i++) {
    /** @type {{ store: Store, id: string } | null} */ let got = null;
    try {
      got = saveCheckpoint(store, stageOne(Array(60000).fill(i), `doc-${i}`));
    } catch (error) {
      assert.match(String(error), OVER);
    }
    if (got === null) continue;
    saved++;
    readsBack(got.store, got.id);
    store = got.store;
  }
  assert.equal(saved, 5);
  assert.equal(costOf(store) <= STEPS, true);
});
