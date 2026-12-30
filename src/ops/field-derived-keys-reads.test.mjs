import assert from 'node:assert/strict';
import test from 'node:test';
import * as derived from './field-derived.js';

/** The verbs as untyped runtime entry points: these tests hand them what no type allows. */
const evaluateDerivedFields = /** @type {(...args: unknown[]) => ReturnType<typeof derived.evaluateDerivedFields>} */ (
  derived.evaluateDerivedFields);
const explainDerivedValue = /** @type {(...args: unknown[]) => ReturnType<typeof derived.explainDerivedValue>} */ (
  derived.explainDerivedValue);
const detectDerivedCycles = /** @type {(...args: unknown[]) => string[][]} */ (derived.detectDerivedCycles);
const codeOf = (result) => result.findings[0]?.code;

test('a list is still read through its own length, as before', () => {
  const doc = { items: [1, 2], record: { length: 5 } };
  const result = evaluateDerivedFields({ a: '{{items.length}}', b: '{{record.length}}',
    c: { op: 'round', args: [{ field: 'items.length' }] }, d: { op: 'count', args: [{ field: 'items' }] } }, doc);
  assert.deepEqual(result.values, { a: '2', b: '5', c: 2, d: 2 });
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{items.size}}' }, doc)), 'derived-missing');
});

test('a cycle anywhere in the doc refuses it, a shared record does not', () => {
  const loop = { name: 'Ada' };
  loop.self = loop;
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{loop.name}}' }, { loop })), 'derived-doc');
  const shared = { name: 'Ada' };
  assert.deepEqual(evaluateDerivedFields({ a: '{{x.name}}{{y.name}}' }, { x: shared, y: shared }).values,
    { a: 'AdaAda' });
});
