// insert-after, remove-block, restore-removed-block and move-block read an op's fields as its own: a key only
// Object.prototype holds is never read as the op's section, places, rows or index, so a polluted prototype neither
// refuses every op nor changes what one does or the inverse it returns.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { applyInsertAfter } from './insert-after.js';
import { applyMoveBlock } from './move-block.js';
import { applyRemoveBlock, restoreRemovedBlock } from './remove-block.js';

/** Runs `run` with `key` set on Object.prototype, and takes it off again whatever happens.
 * @param {string} key @param {unknown} value @param {() => void} run */
function polluted(key, value, run) {
  Object.defineProperty(Object.prototype, key, { value, configurable: true, writable: true });
  try {
    run();
  } finally {
    delete /** @type {any} */ (Object.prototype)[key];
  }
}

/** Each verb on a fresh page, as JSON so a result and its inverse compare whole. */
const verbs = {
  insert: () => applyInsertAfter(createM1Page(),
    { op: 'insert-after', afterId: 'h1', block: { id: 'added', type: 'paragraph', text: 'Added' } }),
  remove: () => applyRemoveBlock(createM1Page(), { op: 'remove-block', id: 'p1' }, true),
  move: () => applyMoveBlock(createM1Page(), { op: 'move-block', id: 'p1', to: 0 }),
  restore: () => {
    const { section, inverse } = applyRemoveBlock(createM1Page(), { op: 'remove-block', id: 'h1' }, true);
    const { rows: _rows, ...restore } = /** @type {any} */ (inverse);
    return restoreRemovedBlock(section, restore);
  },
};
const run = (/** @type {() => unknown} */ verb) => {
  try {
    return JSON.stringify(verb());
  } catch (error) {
    return `refused: ${/** @type {Error} */ (error).message}`;
  }
};

test('each verb does the same with a polluted Object.prototype as without', () => {
  const clean = Object.fromEntries(Object.entries(verbs).map(([name, verb]) => [name, run(verb)]));
  for (const [name, result] of Object.entries(clean)) assert.doesNotMatch(result, /^refused/, name);
  const pollutions = /** @type {[string, unknown][]} */ ([['section', 'elsewhere'], ['places', {}],
    ['rows', { wide: { p1: [9, 1, 10, 2] } }], ['op', 'insert-after']]);
  for (const [key, value] of pollutions) {
    polluted(key, value, () => {
      for (const [name, verb] of Object.entries(verbs)) assert.equal(run(verb), clean[name], `${name} with ${key}`);
    });
  }
});

test('an op that names its own section still targets it, and an inherited op verb is no verb', () => {
  const page = createM1Page();
  assert.throws(() => applyMoveBlock(page, { op: 'move-block', section: 'other', id: 'p1', to: 0 }), /different/);
  const { inverse } = applyInsertAfter(page,
    { op: 'insert-after', section: page.id, afterId: 'h1', block: { id: 'added', type: 'paragraph', text: 'A' } });
  assert.deepEqual(inverse, { op: 'remove-block', section: page.id, id: 'added' });
  polluted('op', 'move-block', () => {
    assert.throws(() => applyMoveBlock(createM1Page(), /** @type {any} */ ({ id: 'p1', to: 0 })), /expected a move/);
  });
});
