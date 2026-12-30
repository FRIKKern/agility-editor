import assert from 'node:assert/strict';
import test from 'node:test';
import { applyFieldMigration, undoFieldMigration } from './field-migrate.js';
import { OpRefused } from './place.js';

const block = (name) => ({ id: name, type: 'paragraph', binding: { field: name, fallback: 'Pending' } });
const rename = { op: 'renameField', from: 'title', to: 'heading' };
const fixture = () => ({ fields: { title: 'Sample', aside: 'Other' }, blocks: [block('title')] });
const refused = (code) => (error) => error instanceof OpRefused && error.code === code;

test('results are ordinary objects and a __proto__ key stays own data', () => {
  const doc = { fields: { title: 'Sample' }, blocks: [JSON.parse('{"id":"x","__proto__":{"planted":1}}')] };
  const result = applyFieldMigration(doc, {}, rename);
  assert.equal(Object.getPrototypeOf(result.doc), Object.prototype);
  assert.equal(Object.getPrototypeOf(result.doc.fields), Object.prototype);
  assert.equal(Object.getPrototypeOf(result.plan.rewrites), Array.prototype);
  const kept = result.doc.blocks[0];
  assert.equal(Object.getPrototypeOf(kept), Object.prototype);
  assert.deepEqual(Object.getOwnPropertyDescriptor(kept, '__proto__').value, { planted: 1 });
  assert.equal(kept.planted, undefined);
});

test('an inverse copied with its symbol undoes; a forged or accessor inverse is refused unread', () => {
  const doc = fixture(), surfaces = { web: { blocks: [block('title')] } };
  const result = applyFieldMigration(doc, surfaces, rename);
  const copied = { ...result.inverse };
  assert.deepEqual(undoFieldMigration(result.doc, result.surfaces, copied), { doc, surfaces });
  const [key] = Object.getOwnPropertySymbols(result.inverse);
  let ran = false;
  const accessor = Object.defineProperty({}, key, { get() { ran = true; return {}; }, enumerable: true });
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, accessor), refused('migration-inverse'));
  assert.equal(ran, false);
  for (const inverse of [undefined, null, 'x', {}, { [Symbol('field-migration')]: {} }]) {
    assert.throws(() => undoFieldMigration(result.doc, result.surfaces, inverse), refused('migration-inverse'));
  }
  const failing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.throws(() => undoFieldMigration(result.doc, result.surfaces, failing), refused('migration-data'));
});
