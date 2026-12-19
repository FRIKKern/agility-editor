import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from '../ops/place.js';
import { MAX_DEPTH, MAX_VISITS, searchReader } from './doc-search-read.js';
import { applyReplaceOp, planReplaceAll, searchBlocks } from './doc-search.js';

/** @typedef {Record<PropertyKey, unknown>} Rec */

/** @param {unknown} error @param {string} [code] */
const refusal = (error, code = 'search-data') =>
  error instanceof OpRefused && /** @type {OpRefused} */ (error).code === code;
const refuse = (/** @type {unknown} */ error) => refusal(error);
const refuseAs = (/** @type {string} */ code) => (/** @type {unknown} */ error) => refusal(error, code);

/** `levels` records, one inside the next, around `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let value = leaf;
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}

/** A plain document whose first block holds `extra` at depth 3 (doc 0, blocks 1, block 2). @param {unknown} extra */
const doc = (extra) => ({ blocks: [{ id: 'p', type: 'paragraph', text: 'Trail', extra }] });

test('one reader remembers a failed read: a throwing proxy\'s trap runs once across two reads', () => {
  let traps = 0;
  const hostile = new Proxy({}, { getPrototypeOf() { traps++; throw new Error('trap'); } });
  const reader = searchReader();
  assert.equal(reader.read(hostile), reader.unread);
  assert.equal(reader.read(hostile), reader.unread);
  assert.equal(reader.read({ again: hostile }), reader.unread);
  assert.equal(traps, 1);
});

test('the memo is asked before any live check, so a proxy revoked after its first read stays read', () => {
  const { proxy, revoke } = Proxy.revocable({ text: 'Trail' }, {});
  const reader = searchReader();
  const first = reader.read(proxy);
  revoke();
  assert.equal(reader.read(proxy), first);
  assert.deepEqual(reader.read([proxy]), [first]);
  const fresh = searchReader();
  assert.equal(fresh.read(proxy), fresh.unread, 'a fresh reader never sees the first one\'s memo');
});

test('a fresh reader meets a revoked proxy as unreadable, never as a throw', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const reader = searchReader();
  assert.equal(reader.read(proxy), reader.unread);
  assert.throws(() => searchBlocks(doc(proxy), 'trail'), refuse);
});

test('every argument shares one budget: an omitted or primitive argument costs a step too', () => {
  // A list of n primitives costs 1 visit, n + 1 keys, n item visits and 1 visit of its length: 2n + 3.
  const n = MAX_VISITS / 2 - 2;
  for (const extra of [undefined, 0, 'x', null]) {
    const reader = searchReader();
    assert.notEqual(reader.read(new Array(n).fill(0)), reader.unread);
    assert.equal(reader.read(extra), extra, 'the last step the budget holds');
    assert.equal(reader.read(extra), reader.unread, String(extra));
  }
});

test('a list\'s length is a visit: it costs a step and sits one level below the list', () => {
  const over = searchReader();
  // 2n + 3 steps with n = MAX_VISITS / 2 - 1 is one past the budget only because the length is charged.
  assert.equal(over.read(new Array(MAX_VISITS / 2 - 1).fill(0)), over.unread);
  // The document's extra sits at depth 3, so an empty list nested MAX_DEPTH - 3 deep has its length past the cap.
  assert.equal(searchBlocks(doc(nest(MAX_DEPTH - 4, [])), 'trail').length, 1);
  assert.throws(() => searchBlocks(doc(nest(MAX_DEPTH - 3, [])), 'trail'), refuse);
  assert.throws(() => planReplaceAll(doc(nest(MAX_DEPTH - 3, [])), 'trail', 'Path'), refuse);
  // The op is its own argument: op 0, patch 1, title 2.
  const op = (/** @type {number} */ levels) => ({ op: 'patch-block', id: 'p', patch: { title: nest(levels, []) } });
  assert.throws(() => applyReplaceOp(doc(0), /** @type {never} */ (op(MAX_DEPTH - 3))), refuseAs('patch'));
  assert.throws(() => applyReplaceOp(doc(0), /** @type {never} */ (op(MAX_DEPTH - 2))), refuse);
});

test('a list shared on many paths is paid for on each path the search walks', () => {
  const shared = new Array(513).fill('x');
  const wide = { blocks: [{ id: 'p', type: 'paragraph', text: new Array(513).fill(shared) }] };
  assert.throws(() => searchBlocks(wide, 'x'), refuse);
  assert.throws(() => planReplaceAll(wide, 'x', 'y'), refuse);
  let pairs = /** @type {unknown} */ ('x');
  for (let i = 0; i < 20; i++) pairs = [pairs, pairs];
  assert.throws(() => searchBlocks({ blocks: [{ id: 'p', type: 'paragraph', text: pairs }] }, 'x'), refuse);
  const narrow = { blocks: [{ id: 'p', type: 'paragraph', text: new Array(64).fill(new Array(64).fill('x')) }] };
  assert.equal(searchBlocks(narrow, 'x').length, 64 * 64);
  assert.throws(() => planReplaceAll({ blocks: [{ id: 'p', type: 'paragraph', text: pairs }] }, 'x', 'y'), refuse);
  const narrowPlan = planReplaceAll(narrow, 'x', 'y');
  assert.ok(narrowPlan.ok);
  assert.deepEqual(narrowPlan.batch.ops, [{ op: 'patch-block', id: 'p',
    patch: { text: Array.from({ length: 64 }, () => new Array(64).fill('y')) } }]);
});

test('a replace copies each list once however many of its items match, so a long list plans', () => {
  const items = Array.from({ length: 1000 }, (_, i) => `x${i}`);
  const long = { blocks: [{ id: 'p', type: 'paragraph', text: items }] };
  assert.equal(searchBlocks(long, 'x').length, 1000);
  const plan = planReplaceAll(long, 'x', 'y');
  assert.ok(plan.ok);
  assert.deepEqual(plan.batch.ops, [{ op: 'patch-block', id: 'p',
    patch: { text: Array.from({ length: 1000 }, (_, i) => `y${i}`) } }]);
  assert.deepEqual(long.blocks[0].text, items, 'the caller\'s list is never written');
  const nested = { blocks: [{ id: 'p', type: 'paragraph', text: { items: items.map((text) => ({ text })) } }] };
  const deep = planReplaceAll(nested, 'x', 'y');
  assert.ok(deep.ok);
  assert.deepEqual(deep.batch.ops[0], { op: 'patch-block', id: 'p',
    patch: { text: { items: Array.from({ length: 1000 }, (_, i) => ({ text: `y${i}` })) } } });
  assert.equal(nested.blocks[0].text.items[0].text, 'x0');
});

test('explicit undefined slots and symbol keys are each charged', () => {
  const room = MAX_VISITS / 2 - 50;
  const undefinedSlots = Object.fromEntries(Array.from({ length: room }, (_, i) => [`k${i}`, undefined]));
  assert.equal(searchBlocks(doc(undefinedSlots), 'trail').length, 1);
  const twice = Object.fromEntries(Array.from({ length: room * 2 }, (_, i) => [`k${i}`, undefined]));
  assert.throws(() => searchBlocks(doc(twice), 'trail'), refuse);
  /** @type {Rec} */ const symbols = {};
  for (let i = 0; i < room * 2; i++) symbols[Symbol(`s${i}`)] = 0;
  assert.throws(() => searchBlocks(doc(symbols), 'trail'), refuse);
});

test('a key list is charged before any of its keys is described', () => {
  let described = 0;
  const wide = new Proxy({}, {
    ownKeys: () => Array.from({ length: MAX_VISITS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor: () => { described++; return undefined; },
  });
  assert.throws(() => searchBlocks(doc(wide), 'trail'), refuse);
  assert.throws(() => planReplaceAll(doc(0), 'trail', 'Path', /** @type {never} */ (wide)), refuse);
  assert.equal(described, 0);
});

test('the budget belongs to one call, never the module', () => {
  const half = new Array(Math.floor(MAX_VISITS * 0.4)).fill(0);
  for (let i = 0; i < 6; i++) assert.equal(searchBlocks(doc(half), 'trail').length, 1);
});

test('depth is checked on every visit, a primitive leaf included; a top-level deep list too', () => {
  assert.equal(searchBlocks(doc(nest(MAX_DEPTH - 3, 'leaf')), 'trail').length, 1);
  assert.throws(() => searchBlocks(doc(nest(MAX_DEPTH - 2, 'leaf')), 'trail'), refuse);
  assert.throws(() => searchBlocks(doc(nest(MAX_DEPTH - 2, undefined)), 'trail'), refuse);
  assert.throws(() => searchBlocks(doc(nest(100000, 0)), 'trail'), refuse);
  let deep = /** @type {unknown} */ (0);
  for (let i = 0; i < MAX_DEPTH + 1; i++) deep = [deep];
  assert.throws(() => searchBlocks(doc(0), /** @type {never} */ (deep)), refuse);
});

test('a reused copy carries its height into the depth cap', () => {
  const chain = nest(100, 'leaf');
  assert.throws(() => searchBlocks(doc([chain, nest(MAX_DEPTH - 103, chain)]), 'trail'), refuse);
  assert.equal(searchBlocks(doc([chain, nest(MAX_DEPTH - 104, chain)]), 'trail').length, 1);
});
