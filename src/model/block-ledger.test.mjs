import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK_CONTRACTS, planTurnInto, previewTurnInto, TurnIntoPlanError } from './contracts.js';
import { blockLedger, ledgerSignoff, lossLedger, SIGNOFF } from './loss-ledger.js';
import { TYPE_CONTRACTS } from './type-contracts.js';

const UNSIGNED = { status: 'unsigned', signer: 'owner' };

/** @param {Record<string, any>} block @param {string} type @param {Record<string, string>} [map] */
const preview = (block, type, map) => previewTurnInto(/** @type {any} */ (block), type, map);

test('a mapped field is kept in the preview, not reported as dropped as the declared ledger would', () => {
  const block = { id: 'h1', type: 'heading', heading: 'Welcome', level: 2, label: 'intro' };
  const { drops, ledger } = preview(block, 'paragraph', { heading: 'text' });
  assert.deepEqual(drops, ['label', 'level']);
  assert.deepEqual(ledger.mapped, [{ from: 'heading', to: 'text' }]);
  assert.deepEqual(ledger.kept, ['heading']);
  assert.deepEqual(ledger.dropped, drops);
  assert.ok(ledger.declared.dropped.includes('heading'));
  assert.ok(ledger.kept.every((path) => !ledger.dropped.includes(path)));
  assert.deepEqual(ledger.declared, lossLedger('heading', 'paragraph'));
  const unmapped = preview(block, 'paragraph');
  assert.deepEqual([unmapped.ledger.kept, unmapped.ledger.dropped], [[], ['heading', 'label', 'level']]);
});

test('the preview reports a carried binding as kept and an uncarried one as dropped', () => {
  const text = { id: 'p1', type: 'paragraph', text: 'Hi', binding: { field: 'page.title', mode: 'text' } };
  const carried = preview(text, 'heading', { text: 'heading' });
  assert.deepEqual([carried.ledger.kept, carried.ledger.dropped], [['binding', 'text'], []]);
  const rich = { ...text, binding: { field: 'page.body', mode: 'rich' } };
  const lost = preview(rich, 'heading', { text: 'heading' });
  assert.deepEqual([lost.ledger.kept, lost.ledger.dropped], [['text'], ['binding']]);
  assert.deepEqual(lost.ledger.declared.bindingModes, { kept: ['text'], dropped: ['rich'] });
});

test('a nested map keeps only its leaf and drops the sibling and legacy fields by exact path', () => {
  const block = { id: 'c1', type: 'callout', tone: 'warn', slots: { body: 'Mind the step.', note: 'old' }, mood: 1 };
  const { drops, ledger } = preview(block, 'card', { 'slots.body': 'slots.body', tone: 'tone' });
  assert.deepEqual(drops, ['mood', 'slots.note']);
  assert.deepEqual(ledger.mapped, [{ from: 'slots.body', to: 'slots.body' }, { from: 'tone', to: 'tone' }]);
  assert.deepEqual([ledger.kept, ledger.dropped], [['slots.body', 'tone'], drops]);
});

test('every catalog conversion previews the exact planned drops, its map and an unsigned, frozen ledger', () => {
  let checked = 0;
  for (const [type, contract] of Object.entries(TYPE_CONTRACTS)) {
    for (const target of contract.targets) {
      const label = `${type} -> ${target}`;
      const declared = lossLedger(type, target);
      /** @type {Record<string, any>} */ const block = { id: 'b1', type, legacy: 'x' };
      for (const path of declared.kept) if (!path.includes('.')) block[path] = `${type}:${path}`;
      const map = Object.fromEntries(Object.keys(block).filter((key) => declared.kept.includes(key))
        .reverse().map((key) => [key, key]));
      const { ledger, drops } = preview(block, target, map);
      assert.deepEqual(drops, planTurnInto(/** @type {any} */ (block), target, map).drops, label);
      assert.deepEqual(ledger.dropped, drops, label);
      assert.ok(drops.includes('legacy'), label);
      assert.deepEqual(ledger.kept, Object.keys(map).sort(), label);
      assert.deepEqual(ledger.mapped.map((entry) => entry.from), ledger.kept, label);
      assert.ok(ledger.mapped.every((entry) => map[entry.from] === entry.to), label);
      assert.deepEqual([ledger.from, ledger.to, ledger.declared], [type, target, declared], label);
      assert.strictEqual(ledger.signoff, SIGNOFF, label);
      assert.strictEqual(ledger.declared.signoff, SIGNOFF, label);
      for (const part of [ledger, ledger.mapped, ledger.kept, ledger.dropped, ...ledger.mapped]) {
        assert.ok(Object.isFrozen(part), label);
      }
      checked++;
    }
  }
  assert.ok(checked >= 60, `${checked} previews`);
});

test('the preview ledger owns its lists and leaves the op drops and the map free to change', () => {
  const map = { heading: 'text' };
  const { drops, ledger } = preview({ id: 'h1', type: 'heading', heading: 'Hi', level: 1 }, 'paragraph', map);
  drops.push('extra');
  map.heading = 'content';
  assert.deepEqual(ledger.dropped, ['level']);
  assert.deepEqual(ledger.mapped, [{ from: 'heading', to: 'text' }]);
});

test('previews keep refusing prototype names, unsafe maps and data that is not the block own', () => {
  const block = { id: 'h1', type: 'heading', heading: 'Hi' };
  for (const type of ['__proto__', 'constructor', 'toString', 'missing']) {
    assert.throws(() => preview(block, type), TurnIntoPlanError, type);
    assert.throws(() => preview({ ...block, type }, 'paragraph'), TurnIntoPlanError, type);
  }
  for (const map of [JSON.parse('{"__proto__":"text"}'), { constructor: 'text' }, { 'heading.prototype': 'text' },
    { toString: 'text' }, { heading: 'level' }, { id: 'text' }]) {
    assert.throws(() => preview(block, 'paragraph', map), TurnIntoPlanError, JSON.stringify(map));
  }
  const inherited = Object.assign(Object.create({ heading: 'inherited' }), { id: 'h1', type: 'heading' });
  assert.throws(() => preview(inherited, 'paragraph', { heading: 'text' }), TurnIntoPlanError);
});

test('the eight palette types and the signed count are unchanged: 0 of 30, every conversion unsigned', () => {
  assert.deepEqual(Object.keys(BLOCK_CONTRACTS),
    ['heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards']);
  assert.deepEqual({ ...ledgerSignoff(), unsigned: ledgerSignoff().unsigned.length }, { total: 30, signed: 0,
    unsigned: 30 });
  assert.deepEqual(lossLedger('image', 'figure').signoff, UNSIGNED);
  assert.deepEqual(blockLedger('image', 'figure', {}, false, []).signoff, UNSIGNED);
  assert.ok(Object.isFrozen(SIGNOFF));
});
