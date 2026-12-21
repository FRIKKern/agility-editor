import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldMigration, undoFieldMigration } from './field-migrate.js';
import { DEPTH, reader, STEPS } from './field-migrate-read.js';
import { OpRefused } from './place.js';

const rename = { op: 'renameField', from: 'title', to: 'heading' };
const refused = (code) => (error) => error instanceof OpRefused && error.code === code;
const nest = (depth) => {
  /** @type {unknown} */ let value = 'leaf';
  for (let i = 0; i < depth; i++) value = { next: value };
  return value;
};

test('a value nested to DEPTH is copied and one level more is refused', () => {
  assert.equal(applyFieldMigration({ fields: { title: 'x' }, deep: nest(DEPTH - 1) }, {}, rename).doc.fields.heading,
    'x');
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' }, deep: nest(DEPTH + 1) }, {}, rename),
    refused('migration-data'));
});

test('a list length is held to depth: an empty list may sit at DEPTH - 1, not at DEPTH', () => {
  const listAt = (depth) => {
    /** @type {unknown} */ let value = [];
    for (let i = 0; i < depth; i++) value = { next: value };
    return value;
  };
  assert.doesNotThrow(() => reader().copy(listAt(DEPTH - 1), 'doc'));
  assert.throws(() => reader().copy(listAt(DEPTH), 'doc'), refused('migration-data'));
});

test('a wide document runs past STEPS and is refused with the budget stop', () => {
  const wide = {};
  for (let i = 0; i < STEPS; i++) wide[`k${i}`] = i;
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' }, wide }, {}, rename), refused('budget'));
});

test('an aliased DAG is charged on every visit, not once per object', () => {
  /** @type {object} */ let node = { leaf: 1 };
  for (let i = 0; i < 40; i++) node = { a: node, b: node };
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' }, node }, {}, rename), refused('budget'));
});

test('primitive, omitted and undefined arguments are charged before they are refused', () => {
  for (const value of [undefined, 1n, Symbol('x'), NaN]) {
    const r = reader();
    r.charge(STEPS);
    assert.throws(() => r.copy(value, 'doc'), refused('budget'));
  }
  assert.throws(() => applyFieldMigration({ fields: { title: 'x', gone: undefined } }, {}, rename),
    refused('migration-data'));
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' } }, undefined, rename), refused('migration-data'));
  assert.throws(() => applyFieldMigration({ fields: { title: 'x' } }, {}, undefined), refused('migration-data'));
});

test('own keys are charged by count before any descriptor is read', () => {
  let described = 0;
  const keys = Array.from({ length: 50 }, (_, i) => `k${i}`);
  const many = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor() {
    described++;
    return { value: 1, enumerable: true, configurable: true, writable: true };
  } });
  const r = reader();
  r.charge(STEPS - 10);
  assert.throws(() => r.copy(many, 'doc'), refused('budget'));
  assert.equal(described, 0);
});

test('a symbol key read and sort comparisons are charged to the call', () => {
  const r = reader();
  r.charge(STEPS);
  assert.throws(() => r.read('migration-inverse', { [Symbol('x')]: 1 }, Symbol('y')), refused('budget'));
  const s = reader();
  s.charge(STEPS - 3);
  assert.throws(() => s.sorted(['c', 'b', 'a', 'd']), refused('budget'));
  assert.deepEqual(reader().sorted(['c', 'b', 'a']), ['a', 'b', 'c']);
});

test('a list whose length lies is refused before an item is described', () => {
  const described = [];
  const liar = new Proxy(['title'], {
    getOwnPropertyDescriptor(target, key) {
      described.push(key);
      return key === 'length' ? { value: 3, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  const r = reader();
  assert.throws(() => r.copy(liar, 'from'), refused('migration-data'));
  assert.ok(described.includes('length'));
  const sparse = [1, , 3];
  assert.throws(() => reader().copy(sparse, 'from'), refused('migration-data'));
});

test('cycles are refused and each public call has its own budget', () => {
  const loop = { fields: { title: 'x' } };
  loop.self = loop;
  assert.throws(() => applyFieldMigration(loop, {}, rename), refused('migration-data'));
  const wide = {};
  for (let i = 0; i < STEPS / 40; i++) wide[`k${i}`] = i;
  const doc = { fields: { title: 'x' }, wide };
  const result = applyFieldMigration(doc, {}, rename);
  const restored = undoFieldMigration(result.doc, result.surfaces, result.inverse);
  assert.equal(restored.doc.fields.title, 'x');
});

test('an untouched inverse round-trips with an empty list at depths 61, 62 and 63', () => {
  for (const depth of [61, 62, 63]) {
    /** @type {unknown} */ let value = [];
    for (let i = 1; i < depth; i++) value = { next: value };
    // `doc` sits at depth 0 and `deep` at 1, so the empty list sits at `depth`.
    const doc = { fields: { title: 'x' }, deep: value };
    const result = applyFieldMigration(doc, {}, rename);
    const restored = undoFieldMigration(result.doc, result.surfaces, result.inverse);
    assert.deepEqual(restored, { doc, surfaces: {} }, `${depth}`);
  }
});

test('an inverse envelope with an extra, missing or accessor key is refused', () => {
  const result = applyFieldMigration({ fields: { title: 'x' } }, {}, rename);
  const [key] = Object.getOwnPropertySymbols(result.inverse);
  const payload = result.inverse[key];
  let ran = false;
  const forged = [{ ...payload, extra: 1 }, { before: payload.before }, { before: payload.before, after: [] },
    { ...payload, before: { doc: payload.before.doc } },
    Object.defineProperty({ before: payload.before }, 'after', { get() { ran = true; }, enumerable: true })];
  for (const bad of forged) {
    assert.throws(() => undoFieldMigration(result.doc, result.surfaces, { [key]: bad }), OpRefused);
  }
  assert.equal(ran, false);
});
