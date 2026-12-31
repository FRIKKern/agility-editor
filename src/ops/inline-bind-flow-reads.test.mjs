import assert from 'node:assert/strict';
import test from 'node:test';
import { planInlineBindFlow } from './inline-bind-flow.js';
import { OpRefused } from './place.js';

/** @typedef {Parameters<typeof planInlineBindFlow>[0]} State */
/** @typedef {Record<string, unknown>} Rec */

/** @returns {State} */
function fixture() {
  const section = (id, heading) => ({ id, blocks: [
    { id: 'selected', type: 'heading', heading },
    { id: 'peer', type: 'text', text: 'Other content' },
  ] });
  return { schema: { type: 'page', fields: [] }, doc: {}, surfaces: {
    web: section('wide', 'Source title'), email: section('message', 'Message title'), tui: section('cell', 'Pane'),
  } };
}

const refuse = (code) => (error) => error instanceof OpRefused && error.code === code;
const KINDS = ['get', 'has', 'set', 'getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'defineProperty',
  'deleteProperty', 'apply', 'construct', 'isExtensible', 'preventExtensions', 'setPrototypeOf'];

/** Wraps every object of `value` in a proxy that counts each trap it runs, per object and kind.
 * @param {unknown} value @param {Map<string, number>} counts */
function watched(value, counts, seen = new Map(), path = '$') {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const kind of KINDS) {
    handler[kind] = (...args) => {
      const key = `${path} ${kind}${kind === 'getOwnPropertyDescriptor' ? `[${String(args[1])}]` : ''}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return Reflect[kind](...args);
    };
  }
  const proxy = new Proxy(value, handler);
  seen.set(value, proxy);
  for (const key of Object.keys(value)) value[key] = watched(value[key], counts, seen, `${path}.${key}`);
  return proxy;
}

/** @param {Map<string, number>} counts */
function onceEach(counts) {
  for (const [key, n] of counts) {
    assert.ok(n <= 1, `${key} ran ${n} times`);
    assert.doesNotMatch(key, / (get|has|set|defineProperty|deleteProperty|setPrototypeOf)$/, `${key} ran`);
  }
}

test('plan, preview, apply and inverse each describe every caller object once and never run get or has', () => {
  const counts = new Map();
  const plain = planInlineBindFlow(fixture(), 'selected');
  const state = /** @type {State} */ (watched(fixture(), counts));
  const options = /** @type {object} */ (watched({ label: 'Title' }, counts, new Map(), 'options'));
  const tx = planInlineBindFlow(state, 'selected', options);
  onceEach(counts);
  assert.ok(counts.size > 0);
  counts.clear();
  assert.equal(tx.preview().rollbackVerified, true);
  onceEach(counts);
  counts.clear();
  const after = tx.apply(state);
  onceEach(counts);
  assert.equal(after.surfaces.web.blocks[1], state.surfaces.web.blocks[1]);
  assert.deepEqual(after.doc, { title: 'Source title' });
  assert.deepEqual(plain.apply(fixture()).surfaces.tui.blocks[0].binding, { field: 'source_title', mode: 'text' });
  counts.clear();
  const restored = tx.inverse(after);
  onceEach(counts);
  assert.equal(restored.surfaces.email.blocks[1], state.surfaces.email.blocks[1]);
});

test('a trap that throws is refused as data, and runs once even where its object is met twice', () => {
  for (const kind of ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor']) {
    let runs = 0;
    const peer = new Proxy({ id: 'peer', type: 'text' }, { [kind]() { runs++; throw new Error('trap'); } });
    const state = fixture();
    state.surfaces.web.blocks[1] = /** @type {never} */ (peer);
    state.surfaces.email.blocks[1] = /** @type {never} */ (peer);
    state.surfaces.tui.blocks.push(/** @type {never} */ (peer));
    assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'), kind);
    assert.equal(runs, 1, kind);
  }
});

test('a callable proxy is refused with its own code before any trap runs', () => {
  let traps = 0;
  const counting = () => new Proxy(function () {}, Object.fromEntries(KINDS.map((kind) => [kind, (...args) => {
    traps++;
    return Reflect[kind](...args);
  }])));
  assert.throws(() => planInlineBindFlow(/** @type {never} */ (counting()), 'selected'), refuse('field-state'));
  assert.throws(() => planInlineBindFlow(fixture(), 'selected', /** @type {never} */ (counting())),
    refuse('field-label'));
  const nested = fixture();
  /** @type {Rec} */ (nested.surfaces.email.blocks[1]).text = counting();
  assert.throws(() => planInlineBindFlow(nested, 'selected'), refuse('field-state'));
  const id = fixture();
  assert.throws(() => planInlineBindFlow(id, /** @type {never} */ (counting())), refuse('block'));
  assert.equal(traps, 0);
});

/** A descriptor trap that reports `length` as `n`. @param {number} n */
const lengthOf = (n) => (t, k) => k === 'length'
  ? { value: n, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, k);

test('a lying list is refused before any item is described, and a planted index getter never runs', () => {
  let planted = 0;
  Object.defineProperty(Array.prototype, 2, { configurable: true, get() { planted++; return undefined; } });
  try {
    /** @type {[string, (blocks: unknown[]) => ProxyHandler<unknown[]>][]} */
    const lies = [
      ['a longer length', () => ({ getOwnPropertyDescriptor: lengthOf(3), ownKeys: () => ['0', '1', 'length'] })],
      ['an extra key', () => ({ ownKeys: (t) => [...Reflect.ownKeys(t), 'extra'] })],
      ['a fractional length', () => ({ getOwnPropertyDescriptor: lengthOf(1.5), ownKeys: () => ['0', 'length'] })],
      ['a symbol key', () => ({ ownKeys: (t) => [...Reflect.ownKeys(t), Symbol('extra')] })],
    ];
    for (const [name, lie] of lies) {
      const state = fixture(), blocks = state.surfaces.email.blocks;
      let items = 0;
      const handler = lie(blocks), base = handler.getOwnPropertyDescriptor ?? Reflect.getOwnPropertyDescriptor;
      handler.getOwnPropertyDescriptor = (t, k) => { if (k !== 'length') items++; return base(t, k); };
      state.surfaces.email.blocks = /** @type {never} */ (new Proxy(blocks, handler));
      assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'), name);
      assert.equal(items, 0, name);
    }
    const sparse = fixture();
    sparse.surfaces.tui.blocks.length = 3;
    assert.throws(() => planInlineBindFlow(sparse, 'selected'), refuse('field-state'));
  } finally {
    delete Array.prototype[2];
  }
  assert.equal(planted, 0);
});

test('a listed key with no descriptor is refused, while an own undefined is data', () => {
  const state = fixture();
  state.surfaces.web.blocks[1] = /** @type {never} */ (new Proxy({ id: 'peer', type: 'text' }, {
    ownKeys: () => ['id', 'type', 'ghost'],
    getOwnPropertyDescriptor: (t, k) => Reflect.getOwnPropertyDescriptor(t, k),
  }));
  assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'));
  const own = fixture();
  /** @type {Rec} */ (own.surfaces.web.blocks[1]).ghost = undefined;
  const after = planInlineBindFlow(own, 'selected').apply(own);
  assert.equal(Object.hasOwn(after.surfaces.web.blocks[1], 'ghost'), true);
});

test('an accessor outside the document is refused unrun, and no planted prototype member is asked', () => {
  let runs = 0;
  const state = fixture();
  Object.defineProperty(state.surfaces.email.blocks[1], 'text', { enumerable: true, get() { runs++; return 'x'; } });
  assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'));
  const planted = ['bindable', 'editable', 'locked', 'readOnly', 'boundFieldRefs', 'fields'];
  const plain = fixture(), tx = planInlineBindFlow(plain, 'selected', {}), after = tx.apply(plain);
  for (const key of planted) Object.defineProperty(Object.prototype, key, { configurable: true, get() { runs++; } });
  try {
    assert.equal(planInlineBindFlow(fixture(), 'selected', {}).preview().field.name, 'source_title');
    // Undo reads the schema's fields as own data, never through the prototype.
    const schema = Object.create(Object.getPrototypeOf(after.schema));
    for (const [key, value] of Object.entries(after.schema)) if (key !== 'fields') schema[key] = value;
    assert.throws(() => tx.inverse({ ...after, schema }), refuse('field-schema'));
  } finally {
    for (let i = 0; i < planted.length; i++) delete Object.prototype[planted[i]];
  }
  assert.throws(() => planInlineBindFlow(fixture(), 'selected', /** @type {never} */ ({ type: {} })),
    refuse('field-type'));
  assert.throws(() => planInlineBindFlow(fixture(), 'selected', /** @type {never} */ ({ label: Object.create(null) })),
    refuse('field-label'));
  assert.equal(runs, 0);
});

test('the document may stand elsewhere in the state, unless it holds an accessor', () => {
  const state = fixture();
  state.doc = { kept: 'value' };
  /** @type {Rec} */ (state.surfaces.web.blocks[1]).extra = state.doc;
  const after = planInlineBindFlow(state, 'selected').apply(state);
  assert.equal(/** @type {Rec} */ (after.surfaces.web.blocks[1]).extra, state.doc);
  assert.deepEqual(after.doc, { kept: 'value', source_title: 'Source title' });
  let runs = 0;
  Object.defineProperty(state.doc, 'held', { enumerable: true, get() { runs++; return 'x'; } });
  assert.throws(() => planInlineBindFlow(state, 'selected'), refuse('field-state'));
  const first = fixture();
  first.doc = state.doc;
  /** @type {Rec} */ (/** @type {unknown} */ (first.schema)).note = state.doc;
  assert.throws(() => planInlineBindFlow(first, 'selected'), refuse('field-state'));
  assert.equal(runs, 0);
});

test('built-ins replaced after load change nothing', () => {
  const saved = { get: WeakMap.prototype.get, set: WeakMap.prototype.set, has: WeakMap.prototype.has,
    describe: Reflect.getOwnPropertyDescriptor, define: Reflect.defineProperty, proto: Reflect.getPrototypeOf };
  const expected = planInlineBindFlow(fixture(), 'selected').apply(fixture());
  const boom = () => { throw new Error('replaced built-in ran'); };
  WeakMap.prototype.get = WeakMap.prototype.set = WeakMap.prototype.has = boom;
  Reflect.getOwnPropertyDescriptor = Reflect.defineProperty = Reflect.getPrototypeOf = boom;
  let after;
  try {
    const state = fixture();
    after = planInlineBindFlow(state, 'selected').apply(state);
  } finally {
    const keys = ['get', 'set', 'has'];
    for (let i = 0; i < keys.length; i++) WeakMap.prototype[keys[i]] = saved[keys[i]];
    Reflect.getOwnPropertyDescriptor = saved.describe;
    Reflect.defineProperty = saved.define;
    Reflect.getPrototypeOf = saved.proto;
  }
  assert.deepEqual(after, expected);
});
