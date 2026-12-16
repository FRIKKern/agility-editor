import test from 'node:test';
import assert from 'node:assert/strict';
import { planTurnInto } from './contracts.js';
import { LEDGER_VERSION, ledgerSignoff, lossLedger, SIGNOFF, typeLedger } from './loss-ledger.js';
import { TYPE_CONTRACTS } from './type-contracts.js';

const TYPES = Object.keys(TYPE_CONTRACTS);

/** @param {readonly string[]} list @param {string} label */
function sortedDense(list, label) {
  assert.ok(Object.isFrozen(list), label);
  assert.equal(Object.keys(list).length, list.length, `${label} has no holes`);
  assert.deepEqual(list, list.toSorted(), `${label} is sorted`);
}

/** A synthetic block holding a value at every declared path.
 * @param {string} type @returns {import('./types.js').Block} */
function fullBlock(type) {
  /** @type {import('./types.js').Block & Record<string, any>} */ const block = { id: 'b1', type };
  for (const path of TYPE_CONTRACTS[type].fields) {
    const parts = path.split('.');
    const leaf = /** @type {string} */ (parts.pop());
    let parent = block;
    for (const part of parts) parent = parent[part] ??= {};
    parent[leaf] = `${type}:${path}`;
  }
  return block;
}

/** The planner names a dropped subtree once when none of its paths is kept.
 * @param {readonly string[]} dropped @param {readonly string[]} kept */
function storedDrops(dropped, kept) {
  const roots = new Set(kept.map((path) => path.split('.')[0]));
  return [...new Set(dropped.map((path) => roots.has(path.split('.')[0]) ? path : path.split('.')[0]))].sort();
}

test('every ledger of every contract accounts for each declared field and binding mode exactly once', () => {
  let checked = 0;
  for (const type of TYPES) {
    const ledger = typeLedger(type);
    const contract = TYPE_CONTRACTS[type];
    assert.ok(Object.isFrozen(ledger) && Object.isFrozen(ledger.conversions), type);
    assert.equal(ledger.version, LEDGER_VERSION);
    assert.deepEqual(Object.keys(ledger.conversions), contract.targets, type);
    for (const [target, entry] of Object.entries(ledger.conversions)) {
      const label = `${type} -> ${target}`;
      const to = TYPE_CONTRACTS[target];
      assert.deepEqual(entry, lossLedger(type, target), label);
      assert.equal(entry.from, type);
      assert.equal(entry.to, target);
      /** @type {[readonly string[], string][]} */
      const lists = [[entry.kept, 'kept'], [entry.dropped, 'dropped'],
        [entry.bindingModes.kept, 'modes kept'], [entry.bindingModes.dropped, 'modes dropped']];
      for (const [list, name] of lists) sortedDense(list, `${label} ${name}`);
      assert.deepEqual([...entry.kept, ...entry.dropped].sort(), contract.fields.toSorted(), label);
      assert.ok(entry.kept.every((path) => to.fields.includes(path)), label);
      assert.ok(entry.dropped.every((path) => !to.fields.includes(path)), label);
      const modes = entry.bindingModes;
      /** @type {readonly string[]} */ const toModes = to.bindingModes;
      assert.deepEqual([...modes.kept, ...modes.dropped].sort(), contract.bindingModes.toSorted(), label);
      assert.ok(modes.kept.every((mode) => toModes.includes(mode)), label);
      assert.ok(modes.dropped.every((mode) => !toModes.includes(mode)), label);
      assert.strictEqual(entry.roundTrip.restores, entry.kept, label);
      assert.strictEqual(entry.roundTrip.loses, entry.dropped, label);
      assert.equal(entry.roundTrip.exact, entry.dropped.length === 0 && modes.dropped.length === 0, label);
      checked++;
    }
  }
  assert.ok(checked >= 60, `${checked} ledgers`);
});

test('each declared ledger matches what the live planner drops, binds and restores for a full block', () => {
  for (const type of TYPES) {
    for (const target of TYPE_CONTRACTS[type].targets) {
      const label = `${type} -> ${target}`;
      const ledger = lossLedger(type, target);
      const block = fullBlock(type);
      const map = Object.fromEntries(ledger.kept.map((path) => [path, path]));
      const there = planTurnInto(block, target, map);
      assert.deepEqual(there.drops, storedDrops(ledger.dropped, ledger.kept), label);
      const back = planTurnInto({ id: 'b1', type: target, ...there.fields }, type, map);
      assert.deepEqual(back.drops, [], label);
      const restored = { id: 'b1', type, ...back.fields };
      for (const path of ledger.roundTrip.restores) {
        const read = (/** @type {any} */ value) => path.split('.').reduce((node, part) => node?.[part], value);
        assert.equal(read(restored), read(block), `${label} restores ${path}`);
      }
      if (ledger.roundTrip.exact) assert.deepEqual(restored, block, label);
      for (const mode of TYPE_CONTRACTS[type].bindingModes) {
        const binding = { field: 'page.value', mode };
        const plan = planTurnInto({ ...block, binding }, target, map);
        const carried = ledger.bindingModes.kept.includes(mode);
        assert.equal(Object.hasOwn(plan.fields, 'binding'), carried, `${label} ${mode}`);
      }
    }
  }
});

test('the ledgers read as the contracts say for common conversions', () => {
  assert.deepEqual(lossLedger('heading', 'paragraph'), {
    version: 1, from: 'heading', to: 'paragraph', kept: ['align', 'content', 'text'],
    dropped: ['heading', 'label', 'level'], bindingModes: { kept: ['text'], dropped: [] },
    roundTrip: { exact: false, restores: ['align', 'content', 'text'], loses: ['heading', 'label', 'level'] },
    signoff: { status: 'unsigned', signer: 'owner' },
  });
  assert.equal(lossLedger('image', 'figure').roundTrip.exact, true);
  assert.equal(lossLedger('text', 'rich-text').roundTrip.exact, true);
  assert.deepEqual(lossLedger('paragraph', 'heading').bindingModes, { kept: ['text'], dropped: ['rich'] });
  assert.equal(lossLedger('paragraph', 'heading').roundTrip.exact, false);
  assert.deepEqual(lossLedger('list', 'table').kept, []);
  for (const type of TYPES) assert.equal(lossLedger(type, type).roundTrip.exact, true, type);
});

test('no ledger is signed in code: each waits for the owner', () => {
  assert.deepEqual(SIGNOFF, { status: 'unsigned', signer: 'owner' });
  assert.ok(Object.isFrozen(SIGNOFF));
  for (const type of TYPES) {
    const ledger = typeLedger(type);
    assert.strictEqual(ledger.signoff, SIGNOFF, type);
    for (const [target, entry] of Object.entries(ledger.conversions)) {
      assert.strictEqual(entry.signoff, SIGNOFF, `${type} -> ${target}`);
    }
  }
  const state = ledgerSignoff();
  assert.deepEqual(state, { total: 30, signed: 0, unsigned: TYPES });
  assert.ok(Object.isFrozen(state) && Object.isFrozen(state.unsigned));
});

test('ledgers refuse prototype names, non-strings and unknown types', () => {
  const bad = ['__proto__', 'constructor', 'toString', 'prototype', 'missing', '', null, undefined, 7,
    { toString: () => 'heading' }, ['heading'], new String('heading')];
  for (const type of bad) {
    assert.throws(() => lossLedger(type, 'paragraph'), RangeError);
    assert.throws(() => lossLedger('paragraph', type), RangeError);
    assert.throws(() => typeLedger(type), RangeError);
  }
});
