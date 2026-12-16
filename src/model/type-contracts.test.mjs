import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCK_ROLES } from './block-roles.js';
import { BLOCK_CONTRACTS, paletteContract } from './contracts.js';
import { createM1Page } from './m1-page.js';
import { getTypeContract, TYPE_CONTRACTS } from './type-contracts.js';

const MODES = ['text', 'rich', 'media', 'link', 'value'];
const PROTOTYPE_NAMES = ['__proto__', 'constructor', 'prototype', 'toString', 'valueOf', 'hasOwnProperty',
  'isPrototypeOf', '__defineGetter__'];

/** A dense, frozen list of distinct non-empty strings. @param {unknown} list @param {string} label */
function denseNames(list, label) {
  assert.ok(Array.isArray(list), label);
  assert.ok(Object.isFrozen(list), label);
  assert.equal(Object.keys(list).length, list.length, `${label} has no holes`);
  assert.ok(list.every((item) => typeof item === 'string' && item.length > 0), label);
  assert.equal(new Set(list).size, list.length, `${label} has no repeats`);
}

test('the catalog holds 30 frozen, sorted contracts with dense declared lists', () => {
  const types = Object.keys(TYPE_CONTRACTS);
  assert.equal(types.length, 30);
  assert.deepEqual(types, types.toSorted());
  assert.ok(Object.isFrozen(TYPE_CONTRACTS));
  for (const [type, contract] of Object.entries(TYPE_CONTRACTS)) {
    assert.ok(Object.isFrozen(contract), type);
    assert.deepEqual(Object.keys(contract), ['type', 'role', 'fields', 'bindingModes', 'targets'], type);
    assert.equal(contract.type, type);
    assert.strictEqual(getTypeContract(type), contract);
    assert.ok(Object.hasOwn(BLOCK_ROLES, contract.role), `${type} role ${contract.role}`);
    for (const key of /** @type {const} */ (['fields', 'bindingModes', 'targets'])) {
      denseNames(contract[key], `${type}.${key}`);
    }
    for (const path of contract.fields) {
      assert.match(path, /^[a-zA-Z_][a-zA-Z0-9_-]*(?:\.[a-zA-Z_][a-zA-Z0-9_-]*)*$/, `${type}.${path}`);
      assert.ok(!['id', 'type', 'binding'].includes(path.split('.')[0]), `${type}.${path} is reserved`);
      assert.ok(path.split('.').every((part) => !PROTOTYPE_NAMES.includes(part)), `${type}.${path}`);
    }
    assert.ok(contract.bindingModes.every((mode) => MODES.includes(mode)), type);
    for (const target of contract.targets) {
      assert.notEqual(target, type, `${type} does not target itself`);
      assert.ok(getTypeContract(target), `${type} targets ${target}`);
    }
    if (type !== 'divider') {
      assert.ok(contract.fields.length > 0, `${type} declares fields`);
      assert.ok(contract.targets.length > 0, `${type} declares targets`);
    }
  }
  assert.deepEqual(TYPE_CONTRACTS.divider.fields, []);
  assert.deepEqual(TYPE_CONTRACTS.divider.targets, []);
});

test('prototype names, non-strings and unknown types have no contract', () => {
  const sneaky = { toString: () => 'heading' };
  const unknowns = [...PROTOTYPE_NAMES, 'section', 'missing', 'Heading', ' heading', '', null, undefined, 0, 1n,
    true, Symbol('heading'), sneaky, ['heading'], new String('heading'), Object.create(TYPE_CONTRACTS)];
  for (const type of unknowns) assert.equal(getTypeContract(type), null, String(type?.toString?.() ?? type));
  assert.equal(Object.hasOwn(TYPE_CONTRACTS, '__proto__'), false);
});

test('the turn-into palette keeps its eight M1 contracts and shares the catalog lists', () => {
  assert.deepEqual(Object.keys(BLOCK_CONTRACTS),
    ['heading', 'paragraph', 'figure', 'image', 'action', 'quote', 'callout', 'cards']);
  assert.deepEqual(structuredClone(BLOCK_CONTRACTS), {
    heading: { fields: ['heading', 'text', 'content', 'level', 'align', 'label'], bindingModes: ['text'] },
    paragraph: { fields: ['text', 'content', 'align'], bindingModes: ['text', 'rich'] },
    figure: { fields: ['caption', 'child', 'src', 'alt', 'width', 'height', 'fit', 'crop'], bindingModes: ['media'] },
    image: { fields: ['src', 'alt', 'width', 'height'], bindingModes: ['media'] },
    action: { fields: ['href', 'label', 'priority', 'size', 'style'], bindingModes: ['link'] },
    quote: { fields: ['attribution', 'cite', 'text', 'content'], bindingModes: ['text', 'rich'] },
    callout: {
      fields: ['title', 'tone', 'text', 'content', 'slots.body', 'collapsed', 'collapsible'],
      bindingModes: ['text', 'rich'],
    },
    cards: { fields: ['items', 'slots.title', 'slots.body', 'slots.media', 'slots.action'], bindingModes: [] },
  });
  assert.ok(Object.isFrozen(BLOCK_CONTRACTS));
  for (const type of [...PROTOTYPE_NAMES, 'list', 'section', null, ['heading'], new String('heading')]) {
    assert.equal(paletteContract(type), undefined, String(type));
  }
  for (const [type, contract] of Object.entries(BLOCK_CONTRACTS)) {
    assert.strictEqual(paletteContract(type), contract, type);
    assert.ok(Object.isFrozen(contract), type);
    assert.strictEqual(contract.fields, TYPE_CONTRACTS[type].fields, type);
    assert.strictEqual(contract.bindingModes, TYPE_CONTRACTS[type].bindingModes, type);
  }
});

test('every block type the M1 page stores has a contract', () => {
  const page = createM1Page();
  assert.ok(page.blocks.length > 0);
  for (const block of page.blocks) assert.ok(getTypeContract(block.type), `${block.id} ${block.type}`);
});
