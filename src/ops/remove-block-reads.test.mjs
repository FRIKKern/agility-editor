import { deepEqual, equal, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { OpRefused } from './place.js';
import { applyRemoveBlock, restoreRemovedBlock } from './remove-block.js';
import { MAX_DEPTH } from './remove-block-read.js';

/** @typedef {import('./remove-block.js').RestoreOp} RestoreOp */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {import('../model/types.js').Section} Section */

const ownKeys = Reflect.ownKeys;
const ProxyCtor = Proxy, hasOwn = Object.hasOwn;
const section = () => /** @type {Section} */ (/** @type {unknown} */ ({ type: 'section', id: 's1', blocks: [
  { id: 'a', type: 'heading', heading: 'Reading order' }, { id: 'b', type: 'divider' }, { id: 'c', type: 'divider' },
], layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
  frames: { wide: { cols: 12, ref: true, places: { a: { area: [1, 1, 2, 3] } } } }, relations: [] } }));
const op = (/** @type {object} */ more = {}) => ({ op: 'remove-block', id: 'b', ...more });
const ids = (/** @type {{ section: { blocks: { id: string }[] } }} */ r) => r.section.blocks.map((b) => b.id);

/** The code of the OpRefused `run` throws, with its own fields. @param {() => unknown} run */
function refusal(run) {
  /** @type {unknown} */ let caught;
  try { run(); } catch (error) { caught = error; }
  ok(caught instanceof OpRefused, `expected an OpRefused, got ${caught}`);
  for (const key of ['name', 'code', 'findings']) ok(hasOwn(caught, key), `own ${key}`);
  return /** @type {OpRefused} */ (caught).code;
}

/** A chain of `height` objects, `{ next: { next: ... } }`, ending at `end`.
 * @param {number} height @param {unknown} end */
function chain(height, end = 1) {
  /** @type {unknown} */ let node = end;
  for (let i = 0; i < height; i++) node = { next: node };
  return node;
}

test('a removed block, its inverse and the section are the same as before for plain data, and share nothing', () => {
  const input = section(), moved = applyRemoveBlock(input, op({ section: 's1', ifRev: 3 }));
  deepEqual(ids(moved), ['a', 'c']);
  deepEqual(moved.inverse, { op: 'insert-after', section: 's1', afterId: 'a', block: { id: 'b', type: 'divider' } });
  notEqual(moved.section.blocks[0], input.blocks[0]);
  notEqual(/** @type {{ block: object }} */ (moved.inverse).block, input.blocks[1]);
  deepEqual(input, section());
  const local = applyRemoveBlock(section(), op({ id: 'a' }), true);
  deepEqual(local.inverse, { op: 'restore-removed-block', section: 's1', index: 0,
    block: { id: 'a', type: 'heading', heading: 'Reading order' }, places: { wide: { area: [1, 1, 2, 3] } } });
  deepEqual(restoreRemovedBlock(local.section, /** @type {RestoreOp} */ (local.inverse)).section, section());
  for (const [index, at] of [[-1, 1], [0.5, 0], ['1', 1], [NaN, 0]]) {
    const shifted = /** @type {RestoreOp} */ (/** @type {unknown} */ ({ ...local.inverse, index }));
    equal(restoreRemovedBlock(local.section, shifted).section.blocks[+at].id, 'a', `${index}`);
  }
});

test('a list that lies about its length, or lists a symbol, is refused before an item is described', () => {
  let items = 0;
  /** @param {(keys: (string | symbol)[]) => (string | symbol)[]} keys @param {number} [length] */
  const lying = (keys, length) => new ProxyCtor(section().blocks, {
    ownKeys: (t) => keys(Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, key) => {
      if (key !== 'length') items++;
      const entry = Reflect.getOwnPropertyDescriptor(t, key);
      return key === 'length' && length !== undefined && entry ? { ...entry, value: length } : entry;
    },
  });
  for (const blocks of [lying((k) => k, 2 ** 32), lying((k) => k, 2), lying((k) => [...k, Symbol('x')]),
    lying((k) => [...k, 'x']), lying((k) => [...k, '7'])]) {
    equal(refusal(() => applyRemoveBlock({ ...section(), blocks }, op())), 'section');
  }
  equal(items, 0);
});

test('nesting past the depth cap is refused, in whichever order a shared object is reached', () => {
  const deep = section();
  /** @type {Data} */ (deep.blocks[2]).note = chain(MAX_DEPTH + 10);
  equal(refusal(() => applyRemoveBlock(deep, op())), 'section');
  const ok200 = section();
  /** @type {Data} */ (ok200.blocks[2]).note = chain(MAX_DEPTH - 10);
  deepEqual(ids(applyRemoveBlock(ok200, op())), ['a', 'c']);
  const shared = chain(MAX_DEPTH - 20);
  for (const order of [['short', 'long'], ['long', 'short']]) {
    const reused = section(), holder = /** @type {Data} */ (reused.blocks[2]);
    for (const key of order) holder[key] = key === 'short' ? shared : chain(40, shared);
    equal(refusal(() => applyRemoveBlock(reused, op())), 'section', order.join(' then '));
  }
});

test('every visit counts against one call\'s budget, memo hits included, and the next call starts afresh', () => {
  const shared = { kind: 'note' };
  const notes = (/** @type {number} */ lists) => {
    const big = section();
    /** @type {Data} */ (big.blocks[2]).notes = Array.from({ length: lists }, () => Array(20000).fill(shared));
    return big;
  };
  // One list of 20 000 references: 20 001 keys and 20 000 visits, inside the budget.
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
  // Two lists: 40 000 keys alone are still inside it; the 40 000 memo hits on `shared` carry it over.
  equal(refusal(() => applyRemoveBlock(notes(2), op())), 'section');
  deepEqual(ids(applyRemoveBlock(notes(1), op())), ['a', 'c']);
});
