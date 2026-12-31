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
const unexpected = () => { throw new Error('caller code ran'); };

test('a list is still read through its own length, as before', () => {
  const doc = { items: [1, 2], record: { length: 5 } };
  const result = evaluateDerivedFields({ a: '{{items.length}}', b: '{{record.length}}',
    c: { op: 'round', args: [{ field: 'items.length' }] }, d: { op: 'count', args: [{ field: 'items' }] } }, doc);
  assert.deepEqual(result.values, { a: '2', b: '5', c: 2, d: 2 });
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{items.size}}' }, doc)), 'derived-missing');
});

test('an explanation is a clean copy: a live row getter and a revoked findings proxy never escape', () => {
  const result = evaluateDerivedFields({ a: 'x' }, {}, [{ surface: 'web', blockId: 'b', field: 'a' }]);
  const want = explainDerivedValue(result, 'a');
  const plan = [{ surface: 'web', blockId: 'b', field: 'a' }];
  Object.defineProperty(plan[0], 'value', { get: unexpected, enumerable: true });
  const live = explainDerivedValue({ ...result, plan }, 'a');
  assert.deepEqual(live.plan, [{ surface: 'web', blockId: 'b', field: 'a' }]);
  assert.notEqual(live.plan[0], plan[0]);
  assert.equal(Object.getOwnPropertyDescriptor(live.plan[0], 'value'), undefined);
  const dead = Proxy.revocable([], {});
  dead.revoke();
  assert.equal(explainDerivedValue({ ...result, findings: dead.proxy }, 'a'), undefined);
  const thrower = new Proxy([], { ownKeys: () => { throw new Error('trap'); } });
  assert.equal(explainDerivedValue({ ...result, findings: thrower }, 'a'), undefined);
  // A valid result still explains as before, and nothing it returns is the result's own object.
  assert.deepEqual(want, { field: 'a', op: 'template', refs: [], value: 'x',
    plan: [{ surface: 'web', blockId: 'b', field: 'a', value: 'x' }], findings: [] });
  assert.notEqual(want.findings, result.findings);
  assert.notEqual(want.plan[0], result.plan[0]);
});

test('a cycle anywhere in the doc refuses it, a shared record does not', () => {
  const loop = { name: 'Ada' };
  loop.self = loop;
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{loop.name}}' }, { loop })), 'derived-doc');
  const shared = { name: 'Ada' };
  assert.deepEqual(evaluateDerivedFields({ a: '{{x.name}}{{y.name}}' }, { x: shared, y: shared }).values,
    { a: 'AdaAda' });
});
