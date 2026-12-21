import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './binding-picker-read.js';
import { planBindingPicker, reduceBindingPicker } from './binding-picker.js';

// One own-data read per object per call: no getter, lying list or trap decides a view or a plan, an unreadable state
// is a TypeError of ours, and a state past the budget or depth is a RangeError.

/** Hostile input, typed as what the module is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);
/** @param {unknown} state @param {unknown} picker @param {unknown} [action] */
const reduce = (state, picker, action) => reduceBindingPicker(as(state), as(picker), as(action));
/** @param {unknown} state @param {unknown} picker */
const plan = (state, picker) => planBindingPicker(as(state), as(picker));
/** @type {Record<PropertyKey, unknown>} */ const arrayProto = as(Array.prototype);

const target = () => ({ id: 'target', type: 'heading', heading: 'Local', binding: { field: 'old', mode: 'text' } });
const fields = () => [{ name: 'old', type: 'string', title: 'Old' }, { name: 'next', type: 'text', title: 'Next' }];
/** @param {unknown[]} [blocks] @param {unknown[]} [list] @param {unknown} [doc] */
const stateOf = (blocks = [target()], list = fields(), doc = { old: 'Old', next: 'Next' }) => ({
  section: { blocks }, schema: { type: 'page', fields: list }, doc });
const pick = () => ({ id: 'target', selection: { kind: 'field', name: 'next' } });
const OPEN = { type: 'open', id: 'target' };
const VIEW = reduce(stateOf(), null, OPEN);
const PLAN = plan(stateOf(), pick());

test('the baseline opens the picker and plans a rebind', () => {
  assert.deepEqual(VIEW?.candidates.map((row) => row.field.name), ['old', 'next', 'title']);
  assert.deepEqual(PLAN?.forward, [{ op: 'bind-field', id: 'target', field: 'next', mode: 'text' }]);
});

test("the caller's getters never run, and a doc getter still names a taken field", () => {
  let ran = 0;
  const trap = { configurable: true, enumerable: true, get() { ran++; return 'x'; } };
  const block = Object.defineProperty(target(), 'label', trap);
  const doc = Object.defineProperty({ old: 'Old', next: 'Next' }, 'title', trap);
  const state = Object.defineProperty(stateOf([block], fields(), doc), 'extra', trap);
  const view = reduce(state, Object.defineProperty(pick(), 'more', trap), OPEN);
  plan(state, Object.defineProperty(pick(), 'more', trap));
  assert.equal(ran, 0);
  assert.equal(view?.candidates.at(-1)?.field.name, 'title_2');
});

/** @typedef {(value: object) => object} Wrap */

/** A proxy that counts its traps. @param {object} value @param {Record<string, number>} counts */
function counted(value, counts) {
  return new Proxy(value, {
    ownKeys: (t) => { counts.ownKeys++; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => { counts.describe++; return Reflect.getOwnPropertyDescriptor(t, k); },
    get: (t, k, r) => { counts.get++; return Reflect.get(t, k, r); },
    has: (t, k) => { counts.has++; return Reflect.has(t, k); },
    getPrototypeOf: (t) => { counts.proto++; return Reflect.getPrototypeOf(t); },
  });
}

test('each object is listed and described once per call, aliases and all arguments included', () => {
  for (const run of [(/** @type {object} */ state, /** @type {object} */ selection, /** @type {Wrap} */ wrap) =>
    reduce(state, wrap({ id: 'target', selection }), wrap({ type: 'select', selection })),
  (/** @type {object} */ state, /** @type {object} */ selection, /** @type {Wrap} */ wrap) =>
    plan(state, wrap({ id: 'target', selection }))]) {
    /** @type {Record<string, number>[]} */ const all = [];
    /** @type {Wrap} */
    const wrap = (value) => {
      const counts = { ownKeys: 0, describe: 0, get: 0, has: 0, proto: 0, keys: Reflect.ownKeys(value).length };
      all.push(counts);
      return counted(value, counts);
    };
    const selection = wrap({ kind: 'field', name: 'next' }), block = wrap(target());
    const state = wrap({ section: wrap({ blocks: wrap([block, block]) }),
      schema: wrap({ type: 'page', fields: wrap(fields().map(wrap)) }), doc: wrap({ old: 'Old', next: 'Next' }) });
    assert.ok(run(state, selection, wrap));
    for (const { ownKeys, describe, get, has, proto, keys } of all) {
      const once = { ownKeys: 1, describe: keys, get: 0, has: 0, proto: 0 };
      assert.deepEqual({ ownKeys, describe, get, has, proto }, once);
    }
  }
});

test('a lying, holed or trapped part is a TypeError of ours', () => {
  const lying = Object.defineProperty([target()], 'length', { value: 2 });
  const extra = Object.assign([target()], { extra: 1 });
  const accessor = Object.defineProperty([0], '0', { enumerable: true, get: () => target() });
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const cases = [stateOf(lying), stateOf(extra), stateOf(accessor), stateOf([target(), revoked]),
    stateOf(undefined, [revoked]), stateOf(undefined, undefined, throwing), revoked, throwing, null,
    { ...stateOf(), section: revoked }];
  for (const state of cases) {
    for (const run of [() => reduce(state, null, OPEN), () => plan(state, pick())]) {
      assert.throws(run, (error) => error instanceof TypeError && /^binding picker: /.test(error.message));
    }
  }
  assert.throws(() => reduce(stateOf(), null, revoked), /^TypeError: binding picker: /);
});

test('a hole is refused even when Array.prototype plants the index', () => {
  const length = /** @type {PropertyDescriptor} */ (Reflect.getOwnPropertyDescriptor(Array.prototype, 'length'));
  const holed = [, target()];
  try {
    Object.defineProperty(Array.prototype, '0', { configurable: true, value: target() });
    assert.throws(() => reduce(stateOf(holed), null, OPEN), /^TypeError: binding picker: /);
  } finally {
    delete arrayProto[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
});

test("a list's shape is settled before any item is described", () => {
  let items = 0;
  const blocks = new Proxy([], {
    ownKeys: () => ['0', 'length'],
    getOwnPropertyDescriptor: (t, k) => {
      if (k !== 'length') items++;
      return k === 'length' ? Reflect.getOwnPropertyDescriptor(t, k)
        : { value: target(), writable: true, enumerable: true, configurable: true };
    },
  });
  assert.throws(() => reduce(stateOf(blocks), null, OPEN), /^TypeError: binding picker: /);
  assert.equal(items, 0);
});

test('a cycle copies as no value where it comes back, and the result never aliases the caller', () => {
  /** @type {Record<string, unknown>} */ const doc = { old: 'Old', next: 'Next' };
  doc.self = doc;
  const state = stateOf(undefined, undefined, doc);
  const view = reduce(state, null, OPEN);
  assert.deepEqual(view?.candidates.map((row) => row.field.name), ['old', 'next', 'title']);
  const list = fields();
  const again = reduce(stateOf(undefined, list), null, OPEN);
  assert.notEqual(again?.candidates[0].field, list[0]);
  assert.equal(Object.getPrototypeOf(again?.candidates[0].field), Object.prototype);
  assert.deepEqual(plan(stateOf(), pick()), PLAN);
});

/** A chain `depth` records deep. @param {number} depth */
function chain(depth) {
  /** @type {Record<string, unknown>} */ let value = { leaf: 1 };
  for (let i = 1; i < depth; i++) value = { next: value };
  return value;
}

test('a state past DEPTH is a RangeError, also when a reused copy lands deeper', () => {
  assert.ok(reduce(stateOf(undefined, undefined, { deep: chain(DEPTH - 4) }), null, OPEN));
  assert.throws(() => reduce(stateOf(undefined, undefined, { deep: chain(DEPTH + 4) }), null, OPEN), RangeError);
  const shared = chain(DEPTH - 2);
  const state = { doc: { shared }, schema: { type: 'page', fields: fields() },
    section: { blocks: [{ ...target(), extra: { more: shared } }] } };
  assert.throws(() => reduce(state, null, OPEN), RangeError);
  assert.throws(() => plan(state, pick()), RangeError);
});

test('a primitive past DEPTH is a RangeError as much as a record', () => {
  // state 0, doc 1, deep 2: chain(n) puts its leaf number at depth n + 2.
  assert.ok(reduce(stateOf(undefined, undefined, { deep: chain(DEPTH - 2) }), null, OPEN));
  assert.throws(() => reduce(stateOf(undefined, undefined, { deep: chain(DEPTH - 1) }), null, OPEN), RangeError);
});

test('a state past STEPS is a RangeError, and each call has its own budget', () => {
  /** @param {number} count */
  const wide = (count) => {
    /** @type {Record<string, number>} */ const doc = { old: 0, next: 0 };
    for (let i = 0; i < count; i++) doc[`k${i}`] = i;
    return stateOf(undefined, undefined, doc);
  };
  assert.throws(() => reduce(wide(STEPS / 2), null, OPEN), RangeError);
  const near = wide(STEPS / 2 - 200);
  for (let i = 0; i < 3; i++) assert.ok(reduce(near, null, OPEN));
  // A call made from inside another call's trap spends only its own budget.
  let inner = null;
  const outer = { ...stateOf(), doc: new Proxy({ old: 'Old', next: 'Next' }, {
    ownKeys: (t) => { inner = reduce(near, null, OPEN); return Reflect.ownKeys(t); } }) };
  assert.ok(reduce(outer, null, OPEN));
  assert.ok(inner);
});
