import assert from 'node:assert/strict';
import test from 'node:test';
import { OpRefused } from '../ops/place.js';
import { MAX_DEPTH, MAX_VISITS, searchReader } from './doc-search-read.js';
import { planReplaceAll, searchBlocks } from './doc-search.js';

/** @typedef {Record<PropertyKey, unknown>} Rec */

const refuse = (/** @type {unknown} */ error) =>
  error instanceof OpRefused && /** @type {OpRefused} */ (error).code === 'search-data';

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
  // A list of n primitives costs 1 visit, n + 1 keys and n item visits.
  const n = MAX_VISITS / 2 - 1;
  for (const extra of [undefined, 0, 'x', null]) {
    const reader = searchReader();
    assert.notEqual(reader.read(new Array(n).fill(0)), reader.unread);
    assert.equal(reader.read(extra), reader.unread, String(extra));
  }
  const full = searchReader();
  assert.notEqual(full.read(new Array(n - 1).fill(0)), full.unread);
  assert.equal(full.read(undefined), undefined);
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
