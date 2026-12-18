import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './field-suggest-read.js';
import { availableFieldName, bindingSlot, suggestFieldBindings, suggestFieldPromotions } from './field-suggest.js';

/** Hostile input, typed as what the module is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);
/** @param {unknown} state @param {string} [id] */
const suggest = (state, id = 'target') => suggestFieldBindings(as(state), id);
/** @param {unknown} state */
const promote = (state) => suggestFieldPromotions(as(state));
/** @type {Record<PropertyKey, unknown>} */ const objectProto = as(Object.prototype);
/** @type {Record<string, unknown>} */ const global = as(globalThis);

// One own-data read per object per call: no getter, prototype member, lying list, trap or swapped built-in decides a
// suggestion, and a state past the budget or depth is a RangeError.

const target = () => ({ id: 'target', type: 'heading', label: 'Press Title', heading: 'Local' });
const fields = () => [{ name: 'press_title', type: 'string', title: 'Press title' }, { name: 'other', type: 'text' }];
/** @param {unknown[]} blocks @param {unknown[]} [list] @param {unknown} [doc] */
const stateOf = (blocks, list = fields(), doc = { taken: 'x' }) => ({ section: { blocks }, schema: { type: 'page',
  fields: list }, doc });
const repeats = () => [{ id: 'a', type: 'paragraph', text: 'Join us' },
  { id: 'b', type: 'paragraph', text: 'Join us' }];
const BINDINGS = suggest(stateOf([target()]));
const PROMOTIONS = promote(stateOf(repeats()));

test('the baseline proposes the matching field and a new one', () => {
  assert.deepEqual(BINDINGS.map((row) => [row.kind, row.field.name]), [['field', 'press_title'],
    ['field', 'other'], ['new', 'press_title_2']]);
  assert.deepEqual(PROMOTIONS.map((row) => [row.blockIds, row.field.name]), [[['a', 'b'], 'join_us']]);
});

test('planted Object.prototype getters never run or supply a value', () => {
  const planted = ['readOnly', 'locked', 'binding', 'label', 'title', 'name', 'key', 'legacyModes', 'content',
    'doc', 'section', 'schema', 'blocks', 'fields', 'text'];
  let ran = 0;
  /** @type {unknown[]} */ let got = [];
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { ran++; return true; } });
    }
    got = [suggest(stateOf([target()])), promote(stateOf(repeats()))];
  } finally {
    for (const key of planted) delete objectProto[key];
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, [BINDINGS, PROMOTIONS]);
});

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
const zero = () => ({ ownKeys: 0, describe: 0, get: 0, has: 0, proto: 0 });

test('each object is listed once and each key described once per call, aliases included', () => {
  const field = zero(), list = zero(), block = zero();
  const shared = counted({ name: 'press_title', type: 'string', title: 'Press title' }, field);
  const items = counted([shared, shared, { name: 'other', type: 'text' }], list);
  const state = stateOf([counted(target(), block)], items);
  for (let call = 0; call < 2; call++) {
    for (const counts of [field, list, block]) Object.assign(counts, zero());
    assert.deepEqual(suggest(state), BINDINGS);
    assert.deepEqual(field, { ownKeys: 1, describe: 3, get: 0, has: 0, proto: 0 });
    assert.deepEqual(list, { ownKeys: 1, describe: 4, get: 0, has: 0, proto: 0 });
    assert.deepEqual(block, { ownKeys: 1, describe: 4, get: 0, has: 0, proto: 0 });
  }
  const one = zero(), two = zero();
  const slot = bindingSlot(as(counted(target(), one)));
  assert.equal(slot?.modeFor(as(counted({ name: 'press_title', type: 'string', title: 'T' }, two))), 'text');
  assert.deepEqual([one, two], [{ ownKeys: 1, describe: 4, get: 0, has: 0, proto: 0 },
    { ownKeys: 1, describe: 3, get: 0, has: 0, proto: 0 }]);
});

test('an own getter never runs, and a getter binding keeps its block out', () => {
  let ran = 0;
  const get = () => { ran++; return 'Hidden'; };
  const block = Object.defineProperty(target(), 'label', { get, enumerable: true });
  const bound = Object.defineProperty({ id: 'b', type: 'paragraph', text: 'Join us' }, 'binding',
    { get, enumerable: true });
  const rows = suggest(stateOf([block]));
  assert.equal(rows.at(-1)?.field.name, 'title');
  assert.deepEqual(promote(stateOf([repeats()[0], bound])), []);
  assert.equal(ran, 0);
});

test('a page that replaces built-ins changes no suggestion', () => {
  const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */ const saved = [];
  /** @param {object} owner @param {PropertyKey[]} keys @param {unknown} value */
  const swap = (owner, keys, value) => {
    for (let i = 0; i < keys.length; i++) {
      saved[saved.length] = [owner, keys[i], /** @type {PropertyDescriptor} */ (describe(owner, keys[i]))];
      define(owner, keys[i], { configurable: true, writable: true, value });
    }
  };
  const boom = () => { throw new Error('a live built-in was called'); };
  const state = stateOf([target()]), repeated = stateOf(repeats());
  /** @type {unknown[]} */ let got = [];
  try {
    swap(String.prototype, ['normalize', 'replace', 'toLowerCase', 'trim', 'split', 'match', 'at', 'slice',
      'lastIndexOf'], boom);
    swap(Array.prototype, ['find', 'filter', 'flatMap', 'sort', 'map', 'includes', 'indexOf', 'some', 'join', 'push',
      Symbol.iterator], boom);
    swap(Set.prototype, ['has', 'add', Symbol.iterator], boom);
    swap(Map.prototype, ['get', 'set', 'has', Symbol.iterator], boom);
    swap(RegExp.prototype, ['exec', 'test', Symbol.replace, Symbol.match], boom);
    swap(Object, ['getOwnPropertyNames', 'getOwnPropertyDescriptor', 'hasOwn'], boom);
    swap(globalThis, ['structuredClone'], boom);
    got = [suggest(state), promote(repeated)];
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) define(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got, [BINDINGS, PROMOTIONS]);
});

test('revoked and throwing proxies are refused or skipped with errors of ours', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const state of [proxy, { ...stateOf([]), section: proxy }, { ...stateOf([]), doc: proxy }]) {
    assert.throws(() => suggest(state), { name: 'TypeError', message: /^field suggestions: / });
    assert.throws(() => promote(state), { name: 'TypeError', message: /^field suggestions: / });
  }
  const throwing = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(suggest(stateOf([proxy, target(), throwing], [proxy, ...fields(), throwing])), BINDINGS);
  assert.equal(bindingSlot(as(proxy)), undefined);
  assert.equal(bindingSlot(as(target()))?.modeFor(as(proxy)), undefined);
  assert.throws(() => availableFieldName('Title', 'Title', as(new Proxy(new Set(), {}))),
    { name: 'TypeError', message: /^field suggestions: / });
});

test('a list whose keys and length disagree is refused, never read loosely', () => {
  const sym = Object.assign([target()], { [Symbol('extra')]: 1 });
  const extra = Object.assign([target()], { extra: 1 });
  const hole = [target(), , target()];
  const accessor = Object.defineProperty([target()], 0, { get: () => target(), enumerable: true });
  const lying = new Proxy([target()], {
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? { value: 2, writable: true, enumerable: false,
      configurable: false } : Reflect.getOwnPropertyDescriptor(t, k),
  });
  for (const blocks of [sym, extra, hole, accessor, lying]) {
    assert.throws(() => suggest(stateOf(blocks)), { name: 'TypeError', message: /blocks must be a list/ });
    assert.throws(() => suggest(stateOf([target()], as(blocks))), { name: 'TypeError',
      message: /fields must be a list/ });
  }
  const lengthKey = { ...target(), length: 3 };
  assert.deepEqual(suggest(stateOf([lengthKey])), BINDINGS);
});

test('a cycle ends, a shared chain is read once, and the depth cap is a RangeError', () => {
  /** @type {Record<string, unknown>} */ const doc = { taken: 'x' };
  doc.self = doc;
  assert.deepEqual(suggest(stateOf([target()], fields(), doc)), BINDINGS);
  const counts = zero();
  /** @type {unknown} */ let node = counted({ leaf: 1 }, counts);
  for (let i = 0; i < 40; i++) node = { left: node, right: node };
  assert.deepEqual(suggest(stateOf([target()], fields(), { taken: 'x', node })), BINDINGS);
  assert.deepEqual(counts, { ownKeys: 1, describe: 1, get: 0, has: 0, proto: 0 });
  /** @type {unknown} */ let deep = 1;
  for (let i = 0; i < DEPTH; i++) deep = { deep };
  assert.throws(() => suggest(stateOf([target()], fields(), { deep })), { name: 'RangeError',
    message: /nests over/ });
  const shared = { leaf: 1 };
  /** @type {object} */ let chain = { a: shared, b: shared };
  for (let i = 0; i < DEPTH - 6; i++) chain = { a: chain, b: shared };
  assert.throws(() => suggest(stateOf([target()], fields(), { chain, tail: { w: { x: { y: { z: chain } } } } })),
    { name: 'RangeError', message: /nests over/ });
});

test('every value and key counts against the budget, and only the caller\'s', () => {
  // state 4, section 2, blocks 2, schema 3, 'page' 1, fields 2, doc 2, big n + 2, its items n: 18 + 2n steps.
  /** @param {number} n */
  const at = (n) => ({ section: { blocks: [] }, schema: { type: 'page', fields: [] }, doc: { big: Array(n).fill(0) } });
  const fit = (STEPS - 18) / 2;
  assert.deepEqual(suggest(at(fit)), []);
  assert.deepEqual(promote(at(fit)), []);
  assert.throws(() => suggest(at(fit + 1)), { name: 'RangeError', message: /over 250000 reads/ });
  const shared = { leaf: 1 };
  const aliased = { section: { blocks: [] }, schema: { type: 'page', fields: [] },
    doc: { big: Array(fit + 1).fill(shared) } };
  assert.throws(() => promote(aliased), { name: 'RangeError', message: /over 250000 reads/ });
});

test('only the live value filters a field, not the block content', () => {
  /** @param {unknown} state */
  const kinds = (state) => suggest(state).map((row) => [row.kind, row.field.name]);
  const text = { id: 'target', type: 'text', text: 'Hello' };
  assert.deepEqual(kinds(stateOf([text], [{ name: 'body', type: 'portableDoc', title: 'Body' }], {})),
    [['field', 'body'], ['new', 'body_2']]);
  const link = { id: 'target', type: 'link', href: 'example.com' }, url = [{ name: 'dest', type: 'url' }];
  assert.deepEqual(kinds(stateOf([link], url, {}))[0], ['field', 'dest']);
  assert.deepEqual(kinds(stateOf([link], url, { dest: 'no url' })), [['new', 'link']]);
});

test('a binding the copy cannot hold keeps a block out', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  /** @type {Record<string, unknown>} */ const cyclic = { id: 'b', type: 'paragraph', text: 'Join us' };
  cyclic.binding = cyclic;
  const lying = Object.assign([], { extra: 1 });
  for (const binding of [proxy, () => 'copy', lying]) {
    assert.deepEqual(suggest(stateOf([{ ...target(), binding }])), []);
    assert.deepEqual(promote(stateOf([repeats()[0], { ...repeats()[1], binding }])), []);
  }
  /** @type {Record<string, unknown>} */ const self = target();
  self.binding = self;
  assert.deepEqual(suggest(stateOf([self])), []);
  assert.deepEqual(promote(stateOf([repeats()[0], cyclic])), []);
  assert.deepEqual(promote(stateOf([repeats()[0], { ...repeats()[1], binding: undefined }])), PROMOTIONS);
});

test('no test leaves a global changed', () => {
  assert.equal(objectProto.readOnly, undefined);
  assert.equal(typeof global.structuredClone, 'function');
  assert.equal(Array.prototype.length, 0);
  assert.equal(typeof String.prototype.normalize, 'function');
});
