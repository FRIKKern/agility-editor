// Selection reads sections, frames, places, ids and options as own data: a prototype, a hole, an accessor, a proxy
// trap or a spoofed length never supplies a value, and nothing a caller passes makes these planners throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { planBulkMove, planLayerStep, selectInRect } from './selection-ops.js';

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
