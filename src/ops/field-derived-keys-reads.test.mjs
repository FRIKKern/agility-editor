import assert from 'node:assert/strict';
import test from 'node:test';
import * as derived from './field-derived.js';
import { MAX_DEPTH } from './field-derived-read.js';

/** The verbs as untyped runtime entry points: these tests hand them what no type allows. */
const evaluateDerivedFields = /** @type {(...args: unknown[]) => ReturnType<typeof derived.evaluateDerivedFields>} */ (
  derived.evaluateDerivedFields);
const explainDerivedValue = /** @type {(...args: unknown[]) => ReturnType<typeof derived.explainDerivedValue>} */ (
  derived.explainDerivedValue);
const detectDerivedCycles = /** @type {(...args: unknown[]) => string[][]} */ (derived.detectDerivedCycles);
const codeOf = (result) => result.findings[0]?.code;
const unexpected = () => { throw new Error('caller code ran'); };
/** `levels` records, one inside the next. @param {number} levels */
function chain(levels) {
  /** @type {object} */ let value = { end: true };
  for (let i = 0; i < levels; i++) value = { v: value };
  return value;
}
/** @param {object} target @param {PropertyKey} key @param {unknown} value */
const hidden = (target, key, value) => Object.defineProperty(target, key, { value, enumerable: false });

test('every own key is walked: symbol and non-enumerable keys refuse a cycle, a deep chain or a bad proxy', () => {
  const loop = {};
  loop.self = loop;
  const thrower = new Proxy({}, { ownKeys: () => { throw new Error('trap'); } });
  const dead = Proxy.revocable({}, {});
  dead.revoke();
  for (const bad of [loop, chain(MAX_DEPTH + 10), thrower, dead.proxy]) {
    for (const key of [Symbol('hidden'), 'hidden']) {
      const doc = { name: 'Ada' };
      if (typeof key === 'symbol') doc[key] = bad;
      else hidden(doc, key, bad);
      assert.equal(codeOf(evaluateDerivedFields({ a: '{{name}}' }, doc)), 'derived-doc');
      const definitions = { a: 'x' };
      if (typeof key === 'symbol') definitions[key] = bad;
      else hidden(definitions, key, bad);
      assert.equal(codeOf(evaluateDerivedFields(definitions)), 'derived-definitions');
      assert.throws(() => detectDerivedCycles(definitions),
        (/** @type {{finding?: {code: string}}} */ error) => error.finding?.code === 'derived-definitions');
      const row = { surface: 'web', blockId: 'b', field: 'a' };
      if (typeof key === 'symbol') row[key] = bad;
      else hidden(row, key, bad);
      assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, [row])), 'derived-binding');
    }
  }
});

test('symbol keys are described once, their getters never run and their functions never called', () => {
  let described = 0;
  const target = { name: 'Ada' };
  Object.defineProperty(target, Symbol('getter'), { get: unexpected, enumerable: true });
  target[Symbol('function')] = unexpected;
  target[Symbol('callable')] = new Proxy(function callable() {}, { get: unexpected, apply: unexpected,
    getPrototypeOf: unexpected, ownKeys: unexpected });
  const doc = new Proxy(target, { getOwnPropertyDescriptor: (t, k) => {
    described++;
    return Reflect.getOwnPropertyDescriptor(t, k);
  } });
  assert.deepEqual(evaluateDerivedFields({ a: '{{who.name}}', b: '{{who.name}}!' }, { who: doc }).values,
    { a: 'Ada', b: 'Ada!' });
  assert.equal(described, 4);
});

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
