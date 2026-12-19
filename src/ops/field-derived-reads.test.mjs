import assert from 'node:assert/strict';
import test from 'node:test';
import * as derived from './field-derived.js';
import { derivedReader } from './field-derived-read.js';

/** The verbs as untyped runtime entry points: these tests hand them what no type allows. */
const evaluateDerivedFields = /** @type {(...args: unknown[]) => ReturnType<typeof derived.evaluateDerivedFields>} */ (
  derived.evaluateDerivedFields);
const explainDerivedValue = /** @type {(...args: unknown[]) => ReturnType<typeof derived.explainDerivedValue>} */ (
  derived.explainDerivedValue);
const detectDerivedCycles = /** @type {(...args: unknown[]) => string[][]} */ (derived.detectDerivedCycles);
/** @param {unknown} error @returns {{finding?: {code: string}, message?: string}} */
const asRefusal = (error) => /** @type {{finding?: {code: string}, message?: string}} */ (error);

const ref = (field) => ({ field });
const formulas = () => ({
  heading: '{{ loud }} / {{profile.role}}',
  loud: { op: 'upper', args: [ref('clean')] },
  clean: { op: 'trim', args: [ref('profile.name')] },
  size: { op: 'count', args: [ref('items')] },
  pick: { op: 'coalesce', args: ['', ref('missing.ok'), 'x'] },
  whole: { op: 'round', args: [2.5] },
});
const doc = () => ({ profile: { name: '  Ada  ', role: 'editor' }, items: [1, 2, 3], missing: { ok: null } });
const rows = () => [
  { surface: 'tui', blockId: 't', field: 'heading' }, { surface: 'mail', blockId: 'm', field: 'size' },
  { surface: 'web', blockId: 'w', field: 'heading' }, { surface: 'web', blockId: 'a', field: 'heading' },
];
const expected = () => evaluateDerivedFields(formulas(), doc(), rows());
const codeOf = (result) => result.findings[0]?.code;

test('valid input gives the same answer it always gave', () => {
  const result = expected();
  assert.equal(result.ok, true);
  assert.deepEqual(result.values, { clean: 'Ada', loud: 'ADA', heading: 'ADA / editor', size: 3, pick: 'x', whole: 3 });
  assert.deepEqual(result.plan.map((row) => `${row.surface}:${row.blockId}`), ['web:a', 'web:w', 'email:m', 'tui:t']);
  assert.deepEqual(explainDerivedValue(result, 'heading', 'web').plan.length, 2);
});

test('built-ins replaced after load change nothing', () => {
  const want = expected();
  const saved = [], define = Object.defineProperty, describe = Object.getOwnPropertyDescriptor;
  const swap = (owner, key, value) => {
    saved[saved.length] = [owner, key, describe(owner, key)];
    define(owner, key, { value, configurable: true, writable: true });
  };
  const boom = () => { throw new Error('a replaced built-in ran'); };
  const targets = [
    ...['trim', 'indexOf', 'slice', 'toUpperCase', 'toLowerCase', 'charCodeAt', Symbol.iterator]
      .map((key) => [String.prototype, key]),
    ...['sort', 'push', 'pop', 'map', 'join', 'filter', 'flatMap', 'includes', 'at', 'every', 'find', 'indexOf',
      Symbol.iterator].map((key) => [Array.prototype, key]),
    [RegExp.prototype, 'exec'], [RegExp.prototype, 'test'], [Set.prototype, 'has'], [Set.prototype, 'add'],
    ...['get', 'set', 'has', 'keys', 'values'].map((key) => [Map.prototype, key]),
    ...['get', 'set', 'has'].map((key) => [WeakMap.prototype, key]),
    [Math, 'round'], [Math, 'min'], [Number, 'isFinite'], [Number, 'isInteger'], [JSON, 'stringify'],
    ...['keys', 'fromEntries', 'hasOwn', 'getOwnPropertyDescriptor', 'create', 'freeze'].map((key) => [Object, key]),
    ...['apply', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'defineProperty']
      .map((key) => [Reflect, key]),
  ];
  let got, cycles, explained;
  try {
    for (let i = 0; i < targets.length; i++) swap(targets[i][0], targets[i][1], boom);
    got = evaluateDerivedFields(formulas(), doc(), rows());
    cycles = detectDerivedCycles({ a: '{{b}}', b: '{{a}}' });
    explained = explainDerivedValue(got, 'heading', 'mail');
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) define(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got, want);
  assert.deepEqual(cycles, [['a', 'b']]);
  assert.deepEqual(explained, explainDerivedValue(want, 'heading', 'mail'));
});

test('getters planted on Object.prototype and Array.prototype never run', () => {
  const want = expected();
  const keys = ['field', 'op', 'args', 'refs', 'surface', 'blockId', 'value', 'entry', 'back', 'finding', 'items',
    'list', 'data', 'keys', 'plain', 'index', 'low', 'next', 'active', '0', '1', '2', '3', '4', '5', '6', '7'];
  const ran = [];
  try {
    for (const key of keys) for (const proto of [Object.prototype, Array.prototype]) {
      Object.defineProperty(proto, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, configurable: true,
        get() { ran[ran.length] = key; }, set() { ran[ran.length] = key; } }));
    }
    const got = evaluateDerivedFields(formulas(), doc(), rows());
    const refused = evaluateDerivedFields({ bad: { op: 'nope', args: [] } });
    const explained = explainDerivedValue(got, 'heading');
    for (const key of keys) for (const proto of [Object.prototype, Array.prototype]) delete proto[key];
    assert.deepEqual(got, want);
    assert.equal(codeOf(refused), 'derived-formula');
    assert.equal(explained.plan.length, 3);
  } finally {
    for (const key of keys) for (const proto of [Object.prototype, Array.prototype]) delete proto[key];
  }
  assert.deepEqual(ran, []);
});

/** A proxy over `target` that counts each trap and never lets `get` run. */
function counted(target, overrides = {}) {
  const calls = { getPrototypeOf: 0, ownKeys: 0, getOwnPropertyDescriptor: 0, get: 0, has: 0 };
  const proxy = new Proxy(target, {
    getPrototypeOf: (t) => { calls.getPrototypeOf++; return Reflect.getPrototypeOf(t); },
    ownKeys: (t) => { calls.ownKeys++; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => {
      calls.getOwnPropertyDescriptor++;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get: () => { calls.get++; throw new Error('get ran'); },
    has: () => { calls.has++; throw new Error('has ran'); },
    ...overrides,
  });
  return { proxy, calls };
}

test('a proxy is described once per call, however often it is met, and its get trap never runs', () => {
  const { proxy, calls } = counted({ name: 'Ada', role: 'editor' });
  const result = evaluateDerivedFields({ a: '{{p.name}}{{p.role}}', b: '{{p.name}}', c: '{{q.name}}' },
    { p: proxy, q: proxy });
  assert.deepEqual(result.values, { a: 'Adaeditor', b: 'Ada', c: 'Ada' });
  assert.deepEqual(calls, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 2, get: 0, has: 0 });
});

test('the same reader asked twice about a failing proxy fails twice and runs the trap once', () => {
  let ran = 0;
  const failing = new Proxy({}, { ownKeys: () => { ran++; throw new Error('trap'); } });
  const reader = derivedReader();
  for (let i = 0; i < 2; i++) {
    assert.throws(() => reader.view(failing, 0, 'derived-doc', 'doc.fields'),
      (error) => asRefusal(error).finding?.code === 'derived-doc' && asRefusal(error).message !== 'trap');
  }
  assert.equal(ran, 1);
  // Within one public call too: the second meeting is refused from the memo.
  ran = 0;
  const result = evaluateDerivedFields({ a: '{{x.v}}', b: '{{y.v}}' }, { x: failing, y: failing });
  assert.equal(codeOf(result), 'derived-doc');
  assert.equal(ran, 1);
});

test('a proxy revoked after its first read reads the same way again', () => {
  const { proxy, revoke } = Proxy.revocable({ v: 'kept' }, {});
  const reader = derivedReader();
  const first = reader.view(proxy, 0, 'derived-doc', 'doc.fields');
  revoke();
  const again = reader.view(proxy, 0, 'derived-doc', 'doc.fields');
  assert.equal(again, first);
  assert.equal(reader.at(again, 'v', 'derived-doc', 'doc.fields'), 'kept');
});

test('revoked proxies and throwing traps are findings, never a thrown trap error', () => {
  const dead = Proxy.revocable({}, {});
  dead.revoke();
  const thrower = new Proxy({}, { getPrototypeOf: () => { throw new Error('trap'); } });
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, dead.proxy)), 'derived-doc');
  assert.equal(codeOf(evaluateDerivedFields(dead.proxy)), 'derived-definitions');
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{p.v}}' }, { p: thrower })), 'derived-doc');
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'upper', args: thrower } })), 'derived-operand');
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'upper', args: [thrower] } })), 'derived-operand');
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, thrower)), 'derived-binding');
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, [thrower])), 'derived-binding');
  assert.throws(() => detectDerivedCycles(dead.proxy),
    (error) => asRefusal(error).finding?.code === 'derived-definitions');
  assert.equal(explainDerivedValue(thrower, 'a'), undefined);
  assert.equal(explainDerivedValue(dead.proxy, 'a'), undefined);
});

test('a callable proxy is refused before any of its traps runs', () => {
  const { proxy, calls } = counted(function target() {});
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'upper', args: [proxy] } })), 'derived-operand');
  assert.equal(codeOf(evaluateDerivedFields({ a: '{{f}}' }, { f: proxy })), 'derived-value');
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'count', args: [ref('f')] } }, { f: proxy })),
    'derived-value');
  assert.equal(codeOf(evaluateDerivedFields(proxy)), 'derived-definitions');
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, proxy)), 'derived-binding');
  assert.deepEqual(calls, { getPrototypeOf: 0, ownKeys: 0, getOwnPropertyDescriptor: 0, get: 0, has: 0 });
});

test('lying, sparse and padded lists are refused before any item is described', () => {
  const lying = counted(['a', 'b'], { ownKeys: () => ['0', 'length'] });
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'concat', args: lying.proxy } })), 'derived-operand');
  assert.equal(lying.calls.getOwnPropertyDescriptor, 1);
  const padded = Object.assign(['a'], { extra: 1 });
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'concat', args: padded } })), 'derived-operand');
  const sparse = ['a', , 'b'];
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'concat', args: sparse } })), 'derived-operand');
  const gotten = ['a'];
  Object.defineProperty(gotten, 0, { get: () => { throw new Error('getter ran'); } });
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, gotten)), 'derived-binding');
  const longer = counted([1, 2], { getOwnPropertyDescriptor: (t, k) => k === 'length'
    ? { value: 5, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k) });
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'count', args: [ref('n')] } }, { n: longer.proxy })),
    'derived-value');
  class Sub extends Array {}
  assert.equal(codeOf(evaluateDerivedFields({ a: { op: 'count', args: [ref('n')] } }, { n: Sub.of(1) })),
    'derived-value');
});

test('accessors in records read as absent and never run', () => {
  const unexpected = () => { throw new Error('getter ran'); };
  const row = { surface: 'web', blockId: 'b', get field() { return unexpected(); } };
  assert.equal(codeOf(evaluateDerivedFields({ a: 'x' }, {}, [row])), 'derived-binding');
  const source = { get op() { return unexpected(); }, args: ['x'] };
  assert.equal(codeOf(evaluateDerivedFields({ a: source })), 'derived-formula');
  const result = evaluateDerivedFields({ a: 'x' });
  const sneaky = { ...result, get plan() { return unexpected(); } };
  assert.equal(explainDerivedValue(sneaky, 'a'), undefined);
  assert.equal(explainDerivedValue(result, { toString: unexpected }), undefined);
});

test('a cycle in the doc is read through the memo', () => {
  const loop = { name: 'Ada' };
  loop.self = loop;
  const result = evaluateDerivedFields({ a: '{{loop.self.self.self.name}}' }, { loop });
  assert.deepEqual(result.values, { a: 'Ada' });
});
