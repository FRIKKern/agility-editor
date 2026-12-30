import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { isMainThread, parentPort } from 'node:worker_threads';
import { OpRefused } from './place.js';
import { applyRemoveBlock, closeEmptyRows, restoreRemovedBlock } from './remove-block.js';
/** @typedef {import('./remove-block.js').RestoreOp} RestoreOp */
/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/types.js').Place} Place */
// The row test runs this file in a worker, which only closes the rows and posts them, so a hang can be cut off.
const it = isMainThread ? test : () => {};
if (!isMainThread) {
  const places = { a: { area: [2 ** 53, 1, 2 ** 53 + 2, 3] }, b: { area: [1, 1, 2, 3] } };
  const moved = closeEmptyRows(/** @type {Record<string, Place>} */ (/** @type {unknown} */ (places)));
  parentPort?.postMessage({ moved, a: places.a.area });
}
const section = () => /** @type {Section} */ (/** @type {unknown} */ ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } }));
const op = (/** @type {object} */ more = {}) => ({ op: 'remove-block', id: 'b', ...more });

/** `whole` with an object for its id. @param {Section} whole */
const idless = (whole) => /** @type {Section} */ (/** @type {unknown} */ ({ ...whole, id: {} }));

/** The code of the OpRefused `run` throws. @param {() => unknown} run */
function refusal(run) {
  /** @type {unknown} */ let caught;
  try { run(); } catch (error) { caught = error; }
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  return /** @type {OpRefused} */ (caught).code;
}

it('a restore whose op section, section id, index or block id is an object is refused, never stringified', () => {
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  /** @param {Data} more */
  const back = (more) => /** @type {RestoreOp} */ (/** @type {unknown} */ ({ ...local.inverse, ...more }));
  equal(refusal(() => restoreRemovedBlock(local.section, back({ section: {} }))), 'section');
  equal(refusal(() => restoreRemovedBlock(idless(local.section), back({}))), 'section');
  equal(refusal(() => restoreRemovedBlock(local.section, back({ index: {} }))), 'block');
  equal(refusal(() => restoreRemovedBlock(local.section, back({ block: { id: {}, type: 'heading' } }))), 'block');
});
