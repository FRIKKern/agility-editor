import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK_ROLES } from './block-roles.js';
import { BLOCK_CONTRACTS, planTurnInto } from './contracts.js';
import { createM1Page } from './m1-page.js';
import { CORE_30_TYPES, computeLossLedger, getTypeContract, verifyTurnIntoDrops } from './type-catalog.js';

test('the catalog has 30 frozen contracts with declared fields and known targets', () => {
  const types = Object.keys(CORE_30_TYPES);
  assert.equal(types.length, 30);
  assert.deepEqual(types, types.toSorted());
  assert.ok(Object.isFrozen(CORE_30_TYPES));
  for (const [type, contract] of Object.entries(CORE_30_TYPES)) {
    assert.equal(contract.type, type);
    assert.strictEqual(getTypeContract(type), contract);
    assert.ok(Object.hasOwn(BLOCK_ROLES, contract.role), type);
    assert.ok(Object.isFrozen(contract), type);
    for (const value of Object.values(contract).filter(Array.isArray)) {
      assert.ok(Object.isFrozen(value), type);
      assert.ok(value.every((member) => typeof member === 'string' && member.length > 0), type);
      assert.equal(new Set(value).size, value.length, type);
    }
    assert.ok(contract.fields.length > 0, type);
    assert.ok(contract.targets.length > 0, type);
    for (const target of contract.targets) assert.ok(getTypeContract(target), `${type} to ${target}`);
  }
  for (const unknown of ['missing', 'constructor', '__proto__', null, ['heading']]) {
    assert.equal(getTypeContract(unknown), null);
  }
});

test('the catalog includes all existing conversion fields and the M1 page fields', () => {
  for (const [type, existing] of Object.entries(BLOCK_CONTRACTS)) {
    const contract = getTypeContract(type);
    assert.ok(contract);
    for (const field of existing.fields) assert.ok(contract.fields.includes(field), `${type}.${field}`);
    assert.deepEqual(contract.bindingModes, existing.bindingModes, type);
  }
  for (const { id, type, ...fields } of createM1Page().blocks) {
    for (const field of Object.keys(fields)) assert.ok(getTypeContract(type).fields.includes(field), `${id}.${field}`);
  }
});

test('paragraph and image can convert without losing any declared field', () => {
  assert.deepEqual(computeLossLedger('paragraph', 'heading'), {
    from: 'paragraph', to: 'heading', kept: ['align', 'content', 'text'], mapped: {}, drops: [], signed: true,
  });
  assert.deepEqual(computeLossLedger('image', 'figure'), {
    from: 'image', to: 'figure', kept: ['alt', 'height', 'src', 'width'], mapped: {}, drops: [], signed: true,
  });
  for (const [type, { fields }] of Object.entries(CORE_30_TYPES)) {
    const ledger = computeLossLedger(type, type);
    assert.deepEqual(ledger.kept, fields.toSorted(), type);
    assert.deepEqual(ledger.drops, [], type);
  }
});

test('headings and paragraphs can round-trip text and lose only declared heading-specific fields', () => {
  const ledger = computeLossLedger('heading', 'paragraph');
  assert.deepEqual(ledger.kept, ['align', 'content', 'text']);
  assert.deepEqual(ledger.drops, ['heading', 'label', 'level']);
  const heading = { id: 'h1', type: 'heading', text: 'Welcome' };
  const map = { text: 'text' };
  const paragraph = planTurnInto(heading, 'paragraph', map);
  assert.deepEqual(paragraph, { fields: { text: 'Welcome' }, drops: [] });
  assert.deepEqual(planTurnInto({ id: 'h1', type: 'paragraph', ...paragraph.fields }, 'heading', map), paragraph);
});

test('explicit mappings reserve destinations and account for displaced source fields', () => {
  const map = Object.freeze({ heading: 'text' });
  const ledger = computeLossLedger('heading', 'paragraph', map);
  assert.deepEqual(ledger, {
    from: 'heading', to: 'paragraph', kept: ['align', 'content'], mapped: { heading: 'text' },
    drops: ['label', 'level', 'text'], signed: true,
  });
  assert.notStrictEqual(ledger.mapped, map);
  for (const part of [ledger, ledger.kept, ledger.mapped, ledger.drops]) assert.ok(Object.isFrozen(part));
});

test('nested slot paths and explicit mappings have a stable order', () => {
  const first = computeLossLedger('cards', 'callout', { 'slots.title': 'title', 'slots.body': 'slots.body' });
  const second = computeLossLedger('cards', 'callout', { 'slots.body': 'slots.body', 'slots.title': 'title' });
  assert.deepEqual(first, {
    from: 'cards', to: 'callout', kept: [], mapped: { 'slots.body': 'slots.body', 'slots.title': 'title' },
    drops: ['items', 'slots.action', 'slots.media'], signed: true,
  });
  assert.equal(JSON.stringify(first), JSON.stringify(second));
});

test('unknown types and invalid field maps are refused', () => {
  for (const type of ['missing', 'constructor', '__proto__']) {
    assert.throws(() => computeLossLedger(type, 'heading'), RangeError);
    assert.throws(() => computeLossLedger('heading', type), RangeError);
  }
  const getter = Object.defineProperty({}, 'heading', {
    enumerable: true, get() { assert.fail('field maps must contain data properties'); },
  });
  const invalidMaps = [
    null, [], new Date(0), 'heading', { id: 'text' }, { missing: 'text' }, { heading: 'missing' },
    { heading: 1 }, { heading: '__proto__.text' }, { heading: 'text', text: 'text' },
    Object.create({ heading: 'text' }), { [Symbol('heading')]: 'text' }, getter,
  ];
  for (const map of invalidMaps) assert.throws(() => computeLossLedger('heading', 'paragraph', map), RangeError);
});

test('turn-into requires the exact ordered drops even when the ledger is empty', () => {
  const op = {
    op: /** @type {const} */ ('turn-into'), id: 'h1', from: 'heading', type: 'paragraph', map: { heading: 'text' },
  };
  const expectedDrops = ['label', 'level', 'text'];
  assert.deepEqual(verifyTurnIntoDrops({ ...op, drops: expectedDrops }), { ok: true });
  const badLedgers = [
    undefined, 'label', null, ['label', 'text'], ['label', 'level', 'text', 'extra'],
    ['label', 'level', 'wrong'], ['text', 'label', 'level'], ['label', , 'text'], ['label', 'label', 'text'],
  ];
  for (const candidate of [op, ...badLedgers.map((drops) => ({ ...op, drops }))]) {
    assert.deepEqual(verifyTurnIntoDrops(candidate), {
      ok: false, reason: 'turn-into needs the exact sorted loss ledger', expectedDrops,
    });
  }
  const lossless = { op: op.op, id: 'p1', from: 'paragraph', type: 'heading' };
  assert.deepEqual(verifyTurnIntoDrops({ ...lossless, drops: [] }), { ok: true });
  assert.deepEqual(verifyTurnIntoDrops(lossless), {
    ok: false, reason: 'turn-into needs the exact sorted loss ledger', expectedDrops: [],
  });
  assert.throws(() => verifyTurnIntoDrops({ ...lossless, type: 'missing', drops: [] }), RangeError);
  assert.throws(() => verifyTurnIntoDrops({ ...lossless, from: 'missing', drops: [] }), RangeError);
});
