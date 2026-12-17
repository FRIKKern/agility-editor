import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTier1Surface, normalizeSurfaceId, normalizeSurfaceSet } from './surface-id.js';

const NOT_A_SET = { name: 'TypeError', message: 'Expected an iterable of Tier-1 surface IDs' };
const OriginalTypeError = TypeError, OriginalRangeError = RangeError;

/** A data field with no prototype, so a planted Object.prototype.get cannot make it an accessor.
 * @param {unknown} value @returns {PropertyDescriptor} */
const field = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, configurable: true });

/** The error `read` throws, or undefined. Taken before any assert runs, so a replaced global never reaches assert. */
function thrown(read) {
  try {
    read();
  } catch (error) {
    return error;
  }
}

/** Runs `read` with `key` of `owner` set to `value`, and always puts the original back. */
function replaced(owner, key, value, read) {
  const before = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, field(value));
  try {
    return read();
  } finally {
    if (before) Object.defineProperty(owner, key, before);
    else delete owner[key];
  }
}

/** An iterator over `steps`, each handed back as given. */
const iterable = (steps) => ({ [Symbol.iterator]: () => ({ next: () => steps.shift() ?? { done: true } }) });

test('a replaced Object.hasOwn, JSON.stringify, RangeError or TypeError changes no lookup and no refusal', () => {
  assert.equal(replaced(Object, 'hasOwn', () => true, () => isTier1Surface('toString')), false);
  const message = replaced(JSON, 'stringify', () => 'a page', () => thrown(() => normalizeSurfaceId('pdf')).message);
  assert.match(message, /"pdf"/);
  class Planted extends Error {}
  const range = replaced(globalThis, 'RangeError', Planted, () => thrown(() => normalizeSurfaceId('pdf')));
  assert.ok(range instanceof OriginalRangeError && !(range instanceof Planted));
  const type = replaced(globalThis, 'TypeError', Planted, () => thrown(() => normalizeSurfaceSet(3)));
  assert.ok(type instanceof OriginalTypeError && !(type instanceof Planted));
  assert.equal(globalThis.RangeError, OriginalRangeError);
  assert.equal(globalThis.TypeError, OriginalTypeError);
});

test('a replaced Set, Array or Set member, or Symbol leaves a set of IDs as it is', () => {
  const ids = ['tui', 'mail'], set = new Set(['email']);
  const setIterator = Object.getPrototypeOf(new Set().values());
  class EmptySet { add() { return this; } has() { return false; } }
  function* tui() { yield 'tui'; }
  const cases = [
    [globalThis, 'Set', EmptySet, ids, ['email', 'tui']],
    [Array.prototype, 'filter', () => [], ids, ['email', 'tui']],
    [Array.prototype, Symbol.iterator, tui, ['web'], ['web']],
    [Set.prototype, Symbol.iterator, tui, set, ['email']],
    [setIterator, 'next', () => ({ done: true }), set, ['email']],
    [globalThis, 'Symbol', { iterator: Symbol('planted') }, ['web'], ['web']],
  ];
  for (const [owner, key, value, input, expected] of cases) {
    assert.deepEqual(replaced(owner, key, value, () => normalizeSurfaceSet(input)), expected, String(key));
  }
  assert.deepEqual(normalizeSurfaceSet(set), ['email']);
});

test('an index or step field on a prototype is no item, and Array.prototype keeps its length', () => {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  let result;
  try {
    Object.defineProperty(Array.prototype, 0, field('web'));
    result = [thrown(() => normalizeSurfaceSet(Array(1))), thrown(() => normalizeSurfaceSet([, 'tui']))];
  } finally {
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 0), false);
  for (const error of result) assert.ok(error instanceof RangeError && /undefined/.test(error.message));
  // An own `done` the step leaves out is not done, and an own `value` it leaves out is undefined.
  const done = replaced(Object.prototype, 'done', true, () => normalizeSurfaceSet(iterable([{ value: 'web' }])));
  assert.deepEqual(done, ['web']);
  const value = replaced(Object.prototype, 'value', 'web', () => thrown(() => normalizeSurfaceSet(iterable([{}]))));
  assert.ok(value instanceof RangeError && /undefined/.test(value.message));
  assert.equal(Object.hasOwn(Object.prototype, 'done') || Object.hasOwn(Object.prototype, 'value'), false);
});

test('a getter item or step field never runs and refuses the collection, and an iterator left early is closed', () => {
  let runs = 0;
  const getter = (value) => ({ __proto__: null, get: () => (runs++, value), enumerable: true, configurable: true });
  const list = Object.defineProperty(['email'], 1, getter('web'));
  assert.throws(() => normalizeSurfaceSet(list), NOT_A_SET);
  const value = Object.defineProperty({ done: false }, 'value', getter('web'));
  assert.throws(() => normalizeSurfaceSet(iterable([value])), NOT_A_SET);
  const done = Object.defineProperty({ value: 'web' }, 'done', getter(false));
  assert.throws(() => normalizeSurfaceSet(iterable([done])), NOT_A_SET);
  assert.equal(runs, 0);
  let closed = 0;
  function* ids() {
    try {
      yield* ['mail', 'pdf', 'web'];
    } finally {
      closed += 1;
    }
  }
  assert.throws(() => normalizeSurfaceSet(ids()), { name: 'RangeError', message: /"pdf"/ });
  assert.equal(closed, 1);
});

test('a proxied list is described once per field, and its trap errors are refused as data', () => {
  const reads = Object.create(null), gets = [];
  const handler = {
    getOwnPropertyDescriptor(target, key) {
      reads[key] = (reads[key] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get(target, key, receiver) {
      gets.push(key);
      return Reflect.get(target, key, receiver);
    },
  };
  const list = new Proxy(['web', 'mail', 'web'], handler);
  assert.deepEqual(normalizeSurfaceSet(list), ['web', 'email']);
  assert.deepEqual({ ...reads }, { length: 1, 0: 1, 1: 1, 2: 1 });
  assert.deepEqual(gets, [], 'no get trap: no Symbol.iterator, no inherited member');
  // One step result reused with new fields: each step reads its own done and value once, and afresh.
  for (const key in reads) delete reads[key];
  const target = { done: false, value: 'tui' }, step = new Proxy(target, handler);
  const steps = [step, step];
  const reused = { [Symbol.iterator]: () => ({ next: () => (steps.length === 1 && (target.value = 'mail'),
    steps.length ? steps.shift() : { done: true }) }) };
  assert.deepEqual(normalizeSurfaceSet(reused), ['email', 'tui']);
  assert.deepEqual({ ...reads }, { done: 2, value: 2 });
  assert.deepEqual(gets, []);
  const trap = () => { throw new Error('trap'); };
  assert.throws(() => normalizeSurfaceSet(new Proxy(['web'], { getOwnPropertyDescriptor: trap })), NOT_A_SET);
  const { proxy, revoke } = Proxy.revocable(['web'], {});
  revoke();
  assert.throws(() => normalizeSurfaceSet(proxy), NOT_A_SET);
  assert.throws(() => normalizeSurfaceSet({ [Symbol.iterator]: () => ({ next: trap }) }), NOT_A_SET);
  assert.throws(() => normalizeSurfaceSet(iterable([new Proxy({}, { getOwnPropertyDescriptor: trap })])),
    NOT_A_SET);
});

test('an iterator\'s members are read as data, and one refused at a step is closed', () => {
  let runs = 0, closed = 0;
  const yields = function* () { yield 'web'; };
  const getter = (value) => ({ __proto__: null, get: () => (runs++, value), configurable: true });
  assert.throws(() => normalizeSurfaceSet(Object.defineProperty({}, Symbol.iterator, getter(yields))), NOT_A_SET);
  const once = (n => () => (n++ ? { done: true } : { value: 'web', done: false }))(0);
  const steps = { __proto__: Object.defineProperty({}, 'next', getter(once)) };
  assert.throws(() => normalizeSurfaceSet({ [Symbol.iterator]: () => steps }), NOT_A_SET);
  const pdf = Object.defineProperty({ next: () => ({ value: 'pdf', done: false }) }, 'return', getter(() => {}));
  assert.throws(() => normalizeSurfaceSet({ [Symbol.iterator]: () => pdf }), { name: 'RangeError' });
  assert.equal(runs, 0, 'no getter runs');
  const refusedStep = (step) => (
    { [Symbol.iterator]: () => ({ next: () => step, return: () => (closed++, {}) }) });
  assert.throws(() => normalizeSurfaceSet(refusedStep(Object.defineProperty({}, 'value', getter('web')))), NOT_A_SET);
  assert.throws(() => normalizeSurfaceSet(refusedStep(Object.defineProperty({}, 'done', getter(false)))), NOT_A_SET);
  assert.equal(runs, 0, 'no step getter runs');
  assert.equal(closed, 2, 'each iterator refused at a step is closed once');
  // Members a class or a generator inherits as data still work.
  class Ids { *[Symbol.iterator]() { yield 'tui'; yield 'mail'; } }
  assert.deepEqual(normalizeSurfaceSet(new Ids()), ['email', 'tui']);
  assert.deepEqual(normalizeSurfaceSet(new Map([['web', 1]]).keys()), ['web']);
});
