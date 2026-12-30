// Selection reads sections, frames, places, ids and options as own data: a prototype, a hole, an accessor, a proxy
// trap or a spoofed length never supplies a value, and nothing a caller passes makes these planners throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { filterSelection, planBulkAlign, planBulkMove, planLayerStep, selectInRect } from './selection-ops.js';

/** @returns {any} */
const doc = () => ({
  type: 'section', id: 's1',
  blocks: [
    { id: 'lead', type: 'heading', role: 'headline', binding: { field: 'hero.title' } },
    { id: 'media', type: 'figure', role: 'illustration' },
    { id: 'note', type: 'text', role: 'copy' },
  ],
  layout: { mode: 'place', frames: {
    wide: { cols: 24, ref: true, places: { lead: { area: [2, 3, 4, 10] }, media: { area: [5, 11, 7, 16], z: 2 } } },
    compact: { cols: 8 },
  } },
});
const both = ['lead', 'media'];
const trap = () => { throw new Error('trap'); };
/** @returns {any} */
const hostile = () => new Proxy({}, { ownKeys: trap, getOwnPropertyDescriptor: trap, get: trap, has: trap });
/** @returns {any} */
const revoked = () => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy; };
const poison = { [Symbol.toPrimitive]: trap, valueOf: trap, toString: trap };

/** Runs `check` with the lures on `target`, and always removes them again, with Array.prototype's length.
 * @param {object} target @param {Record<string, unknown>} lures @param {() => void} check */
function polluted(target, lures, check) {
  const length = Array.isArray(target) ? target.length : undefined;
  for (const [key, value] of Object.entries(lures)) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  try { check(); } finally {
    for (const key of Object.keys(lures)) delete (/** @type {any} */ (target))[key];
    if (length !== undefined) (/** @type {any[]} */ (target)).length = length;
  }
  for (const key of Object.keys(lures)) assert.equal(Object.hasOwn(target, key), false);
  if (length !== undefined) assert.equal((/** @type {any[]} */ (target)).length, length);
}

test('hostile, revoked or spoofed inputs are no data, and never throw', () => {
  for (const bad of [hostile(), revoked()]) {
    assert.deepEqual(filterSelection(bad, both), []);
    assert.deepEqual(filterSelection(doc(), bad), []);
    assert.deepEqual(filterSelection(doc(), both, bad), both);
    assert.deepEqual(selectInRect(doc(), 'wide', bad), []);
    assert.deepEqual(planBulkMove(doc(), 'wide', bad, [1, 0]), []);
    assert.equal(planBulkMove(doc(), 'wide', both, [1, 0], bad).length, 2);
  }
  const placed = doc();
  placed.layout.frames.wide.places.lead = hostile();
  assert.deepEqual(selectInRect(placed, 'wide', [1, 1, 10, 25]), ['media']);
  let reads = 0;
  const spoofed = new Proxy(['lead'], { get: (t, k) => (reads++, k === 'length' ? 1e6 : Reflect.get(t, k)) });
  assert.deepEqual(filterSelection(doc(), spoofed), ['lead']);
  assert.ok(reads < 10, `a spoofed length was walked: ${reads} reads`);
  assert.deepEqual(planBulkAlign(doc(), 'wide', both, /** @type {any} */ (poison)), []);
});

test('a large selection is read once per block', () => {
  const big = doc();
  big.blocks = Array.from({ length: 100_000 }, (_, i) => ({ id: `b${i}`, role: 'copy' }));
  const ids = big.blocks.map((/** @type {any} */ block) => block.id).reverse();
  const started = performance.now();
  assert.equal(filterSelection(big, ids, { role: 'copy' }).length, 100_000);
  assert.ok(performance.now() - started < 5000);
  polluted(Object.prototype, { role: 'headline' }, () => assert.equal(filterSelection(big, ids).length, 100_000));
});

test('a layer step never swaps past either end of the paint order', () => {
  const ghost = { id: 'ghost', area: [1, 1, 2, 2], index: 9, z: 5 };
  polluted(Object.prototype, { '-1': ghost }, () => {
    assert.deepEqual(planLayerStep(doc(), 'wide', 'lead', 'backward'), []);
  });
  polluted(Array.prototype, { 2: ghost }, () => {
    assert.deepEqual(planLayerStep(doc(), 'wide', 'media', 'forward'), []);
  });
});
