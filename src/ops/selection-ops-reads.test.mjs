// Selection reads sections, frames, places, ids and options as own data: a prototype, a hole, an accessor, a proxy
// trap or a spoofed length never supplies a value, and nothing a caller passes makes these planners throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterSelection, planBulkAlign, planBulkMove, planLayerStep, selectInRect, selectRange,
} from './selection-ops.js';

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

test('inherited filters, blocks, ids and bindings never change a selection', () => {
  polluted(Object.prototype, { role: 'headline' }, () => assert.deepEqual(filterSelection(doc(), both), both));
  polluted(Object.prototype, { field: 'hero.title' }, () => assert.deepEqual(filterSelection(doc(), both), both));
  polluted(Object.prototype, { fieldBound: false }, () => assert.deepEqual(filterSelection(doc(), both), both));
  polluted(Object.prototype, { blocks: [{ id: 'ghost' }] }, () => {
    assert.deepEqual(filterSelection(/** @type {any} */ ({ id: 's' }), ['ghost']), []);
  });
  polluted(Object.prototype, { binding: { field: 'hero.title' } }, () => {
    assert.deepEqual(filterSelection(doc(), both, { fieldBound: true }), ['lead']);
  });
  polluted(Object.prototype, { id: 'media' }, () => {
    assert.deepEqual(filterSelection(/** @type {any} */ ({ blocks: [{ role: 'copy' }] }), ['media']), []);
  });
});

test('Array.prototype never fills a hole in the blocks or the ids', () => {
  const holed = doc();
  holed.blocks = [holed.blocks[0], , holed.blocks[2]];
  polluted(Array.prototype, { 1: { id: 'media' } }, () => {
    assert.deepEqual(filterSelection(holed, ['lead', 'media', 'note']), ['lead', 'note']);
  });
  polluted(Array.prototype, { 1: 'media' }, () => {
    assert.deepEqual(filterSelection(doc(), ['lead', , 'note']), ['lead', 'note']);
    assert.deepEqual(planBulkMove(doc(), 'wide', ['lead', ,], [1, 0]).length, 1);
  });
});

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

test('an inherited readOnly, derived, area or z never shapes a plan', () => {
  polluted(Object.prototype, { readOnly: true }, () => {
    assert.equal(planBulkMove(doc(), 'wide', both, [1, 0]).length, 2);
  });
  polluted(Object.prototype, { derived: { lead: { area: [1, 1, 2, 2] } } }, () => {
    assert.deepEqual(selectInRect(doc(), 'compact', [1, 1, 10, 9]), []);
  });
  const bare = doc();
  bare.layout.frames.wide.places.note = {};
  polluted(Object.prototype, { area: [1, 1, 2, 2] }, () => {
    assert.deepEqual(selectInRect(bare, 'wide', [1, 1, 10, 25]), ['lead', 'media']);
  });
  polluted(Object.prototype, { z: 1.5 }, () => {
    assert.equal(planLayerStep(doc(), 'wide', 'lead', 'forward').length, 2);
  });
});

test('an area, a rectangle or a delta is exactly its own items, with its own length', () => {
  const holed = doc();
  holed.layout.frames.wide.places.lead.area = [2, 3, , 10];
  polluted(Array.prototype, { 2: 4 }, () => {
    assert.deepEqual(selectInRect(holed, 'wide', [1, 1, 10, 25]), ['media']);
    assert.deepEqual(selectInRect(doc(), 'wide', [1, 1, , 25]), []);
  });
  polluted(Array.prototype, { 1: 1 }, () => assert.deepEqual(planBulkMove(doc(), 'wide', both, [1, ,]), []));
  const long = doc();
  long.layout.frames.wide.places.lead.area = new Proxy([2, 3, 4, 10, 99], {
    get: (t, k) => (k === 'length' ? 4 : Reflect.get(t, k)),
  });
  assert.deepEqual(selectInRect(long, 'wide', [1, 1, 10, 25]), ['media']);
  const odd = /** @type {any} */ (Object.assign([1, 1, 10], { '-1': 25, '1.5': 25 }));
  assert.deepEqual(selectInRect(doc(), 'wide', odd), []);
});

test('columns are a safe integer, never coerced from an object', () => {
  const boxed = doc();
  boxed.layout.frames.wide.cols = { valueOf: () => 24 };
  assert.deepEqual(selectInRect(boxed, 'wide', [1, 1, 10, 25]), []);
  boxed.layout.frames.wide.cols = poison;
  assert.deepEqual(selectInRect(boxed, 'wide', [1, 1, 10, 25]), []);
  assert.deepEqual(planBulkMove(boxed, 'wide', both, [1, 0]), []);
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

test('an item at or past the list\'s own length is none, 2^32 - 1 included', () => {
  assert.deepEqual(filterSelection(doc(), Object.assign([], { 4294967295: 'lead' })), []);
  const far = doc();
  far.blocks = Object.assign([], { 4294967295: { id: 'lead' } });
  assert.deepEqual(filterSelection(far, ['lead']), []);
  assert.deepEqual(selectRange(far, 'lead', 'lead'), []);
  const short = new Proxy(['media', 'lead'], { getOwnPropertyDescriptor: (t, k) => (k === 'length'
    ? { value: 1, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k)) });
  assert.deepEqual(filterSelection(doc(), short), ['media']);
});

test('a frame or block id that is no string is never made a key, and never throws', () => {
  assert.deepEqual(selectInRect(doc(), /** @type {any} */ (poison), [1, 1, 10, 25]), []);
  assert.deepEqual(planBulkMove(doc(), /** @type {any} */ (poison), both, [1, 0]), []);
  assert.deepEqual(planLayerStep(doc(), /** @type {any} */ (poison), 'lead', 'forward'), []);
  const odd = doc();
  odd.blocks[0].id = poison;
  assert.deepEqual(selectInRect(odd, 'wide', [1, 1, 10, 25]), ['media']);
  assert.deepEqual(selectRange(odd, 'media', 'note'), ['media', 'note']);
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
