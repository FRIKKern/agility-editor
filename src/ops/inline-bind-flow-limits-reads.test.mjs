import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_VISITS } from './inline-bind-flow-read.js';
import { planInlineBindFlow } from './inline-bind-flow.js';
import { OpRefused } from './place.js';

/** @typedef {Parameters<typeof planInlineBindFlow>[0]} State */
/** @typedef {Record<string, unknown>} Rec */

/** @param {unknown} [extra] what the Web peer block holds at `extra` @returns {State} */
function fixture(extra) {
  const section = (id, heading) => ({ id, blocks: [
    { id: 'selected', type: 'heading', heading },
    { id: 'peer', type: 'text', text: 'Other content' },
  ] });
  const state = { schema: { type: 'page', fields: [] }, doc: {}, surfaces: {
    web: section('wide', 'Source title'), email: section('message', 'Message title'), tui: section('cell', 'Pane'),
  } };
  if (extra !== undefined) /** @type {Rec} */ (state.surfaces.web.blocks[1]).extra = extra;
  return state;
}

const refuse = (code) => (error) => error instanceof OpRefused && error.code === code;
const plans = (state) => planInlineBindFlow(state, 'selected').apply(state).doc;

// state 0, surfaces 1, web 2, blocks 3, peer 4: the peer's `extra` is met at depth 5.
const EXTRA = 5;
/** `levels` records, one inside the next, around `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}

test('every visit costs a step: primitives, undefined and null as much as records', () => {
  const room = MAX_VISITS - 200;
  for (const item of [0, undefined, null, 'x']) {
    assert.deepEqual(plans(fixture(new Array(room / 2).fill(item))), { source_title: 'Source title' });
    assert.throws(() => plans(fixture(new Array(room).fill(item))), refuse('field-state'), String(item));
  }
});

test('memo hits are charged: fresh keys and reads stay well under the budget, the hits push it over', () => {
  const shared = { a: 1 };
  // Fresh: one key per item and one object of two steps; each item past the first is a memo hit of one step.
  const items = Math.ceil(MAX_VISITS * 0.55);
  assert.ok(items + 200 < MAX_VISITS);
  assert.throws(() => plans(fixture(new Array(items).fill(shared))), refuse('field-state'));
  assert.deepEqual(plans(fixture(new Array(Math.floor(MAX_VISITS * 0.45)).fill(shared))),
    { source_title: 'Source title' });
});

test('the budget belongs to one call, never the module', () => {
  const half = new Array(Math.floor(MAX_VISITS * 0.4)).fill(0);
  for (let i = 0; i < 6; i++) assert.deepEqual(plans(fixture(half)), { source_title: 'Source title' });
});

test('an object\'s key list is charged before any of its keys is described', () => {
  let described = 0;
  const wide = new Proxy({}, {
    ownKeys: () => Array.from({ length: MAX_VISITS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.throws(() => plans(fixture(wide)), refuse('field-state'));
  assert.equal(described, 0);
});

test('depth is checked on every visit, a primitive leaf included', () => {
  assert.deepEqual(plans(fixture(nest(MAX_DEPTH - EXTRA, 'leaf'))), { source_title: 'Source title' });
  assert.throws(() => plans(fixture(nest(MAX_DEPTH - EXTRA + 1, 'leaf'))), refuse('field-state'));
  assert.throws(() => plans(fixture(nest(MAX_DEPTH - EXTRA + 1, undefined))), refuse('field-state'));
  assert.throws(() => plans(fixture(nest(100000, 0))), refuse('field-state'));
});

test('a reused copy carries its height, and a leaf, empty record or empty list has none', () => {
  const chain = nest(100, 'leaf');
  // The chain is met first near the top, then again deep enough that its height runs past the cap.
  const deepAgain = [chain, nest(MAX_DEPTH - EXTRA - 100, chain)];
  assert.throws(() => plans(fixture(deepAgain)), refuse('field-state'));
  for (const empty of [{}, []]) {
    // Met at depth 6 first, then reused at exactly the deepest level a value may sit.
    const reuse = [empty, nest(MAX_DEPTH - EXTRA - 1, empty)];
    assert.deepEqual(plans(fixture(reuse)), { source_title: 'Source title' });
    assert.throws(() => plans(fixture([empty, nest(MAX_DEPTH - EXTRA, empty)])), refuse('field-state'));
  }
});

test('a cycle is refused, while one object met on two paths is read once', () => {
  const loop = /** @type {Rec} */ ({});
  loop.self = loop;
  assert.throws(() => plans(fixture(loop)), refuse('field-state'));
  const twice = { note: 'shared' };
  const state = fixture([twice, twice]);
  const after = planInlineBindFlow(state, 'selected').apply(state);
  const extra = /** @type {unknown[]} */ (/** @type {Rec} */ (after.surfaces.web.blocks[1]).extra);
  assert.equal(extra[0], twice);
  assert.equal(extra[1], twice);
});
