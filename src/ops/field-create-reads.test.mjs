// Field creation reads its state and options once per call as own data, on built-ins taken at load: no getter runs,
// no prototype supplies a slot, a callable proxy is refused before any trap fires, and the next state keeps the
// caller's untouched slots. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readOf, withCall } from './field-create-read.js';
import { applyFieldCreation as applyAny, planFieldCreation, undoFieldCreation as undoAny } from './field-create.js';

/** @param {Record<string, unknown>} block */
const fixture = (block) => ({
  section: { id: 'canvas', blocks: [{ id: 'selected', type: 'heading', heading: 'Title', ...block }] },
  schema: { type: 'page', fields: /** @type {unknown[]} */ ([]) },
  doc: /** @type {Record<string, unknown>} */ ({}),
});
/** @param {unknown} state @param {unknown} [options] */
const plan = (state, options) =>
  planFieldCreation(/** @type {never} */ (state), 'selected', /** @type {never} */ (options));
/** @param {unknown} state @param {unknown} op */
const applyFieldCreation = (state, op) => applyAny(/** @type {never} */ (state), /** @type {never} */ (op));
/** @param {unknown} state @param {unknown} op */
const undoFieldCreation = (state, op) => undoAny(/** @type {never} */ (state), /** @type {never} */ (op));

/** @typedef {{ traps: number, keys: Map<object, number>, described: Map<object, PropertyKey[]> }} Log */
const newLog = () => /** @type {Log} */ ({ traps: 0, keys: new Map(), described: new Map() });
const REFLECT = /** @type {Record<string, (...args: unknown[]) => unknown>} */ (/** @type {unknown} */ (Reflect));

/** A proxy over `target` that counts every trap, each ownKeys and each key described.
 * @param {object} target @param {Log} log @returns {never} */
function watched(target, log) {
  /** @type {Record<string, (...args: unknown[]) => unknown>} */ const handler = {};
  for (const name of ['get', 'has', 'set', 'apply', 'construct', 'getPrototypeOf', 'defineProperty',
    'deleteProperty', 'ownKeys', 'getOwnPropertyDescriptor', 'isExtensible', 'preventExtensions']) {
    handler[name] = (...args) => {
      log.traps++;
      if (name === 'ownKeys') log.keys.set(target, (log.keys.get(target) ?? 0) + 1);
      if (name === 'getOwnPropertyDescriptor') {
        const list = log.described.get(target) ?? [];
        list.push(/** @type {PropertyKey} */ (args[1]));
        log.described.set(target, list);
      }
      return REFLECT[name](...args);
    };
  }
  return /** @type {never} */ (/** @type {unknown} */ (new Proxy(target, handler)));
}

/** @param {Log} log */
function readOnce(log) {
  for (const [, count] of log.keys) assert.equal(count, 1);
  for (const [, keys] of log.described) assert.equal(new Set(keys).size, keys.length);
}

test('reads every object of the state and options once per call, a shared one included', () => {
  const log = newLog();
  const shared = watched({ label: 'Shared' }, log);
  const content = watched({ blocks: watched([watched({ type: 'text', text: 'Body' }, log)], log) }, log);
  const block = watched({ id: 'selected', type: 'paragraph', text: 'Body', content, extra: shared }, log);
  const peer = watched({ id: 'peer', type: 'text', binding: watched({ field: 'other' }, log), extra: shared }, log);
  const state = watched({
    section: watched({ id: 'canvas', blocks: watched([block, peer], log) }, log),
    schema: watched({ type: 'page', fields: watched([watched({ name: 'kept', type: 'text', title: 'K' }, log)], log) },
      log),
    doc: watched({ kept: 'Kept' }, log),
  }, log);
  const made = plan(state, shared);
  assert.equal(made.field.name, 'shared');
  readOnce(log);
  assert.ok(log.keys.size >= 10);
  const second = newLog();
  const again = watched({ type: 'rich-text' }, second);
  assert.equal(plan(fixture({ type: 'paragraph', text: 'One' }), again).type, 'rich-text');
  readOnce(second);
});

test('no prototype key supplies a slot and no getter runs', () => {
  const planted = ['content', 'binding', 'readOnly', 'locked', 'label', 'type', 'section', '0'];
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  const list = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (Array.prototype));
  let fired = 0;
  try {
    for (const key of planted) {
      Object.defineProperty(proto, key, { configurable: true, get() { fired++; return 'planted'; } });
    }
    Object.defineProperty(list, '0', { configurable: true, get() { fired++; return 'planted'; } });
    const state = fixture({});
    const made = plan(state, {});
    const done = applyFieldCreation(state, made);
    undoFieldCreation(done.state, done.inverse);
    assert.equal(made.initialValue, 'Title');
  } finally {
    for (let i = 0; i < planted.length; i++) delete proto[planted[i]];
    delete list['0'];
  }
  assert.equal(fired, 0);
  const getter = fixture({});
  Object.defineProperty(getter.section, 'blocks', { enumerable: true, get() { fired++; return []; } });
  assert.throws(() => plan(getter), { code: 'field-state' });
  const accessor = fixture({});
  Object.defineProperty(accessor.section.blocks[0], 'heading', { enumerable: true, get() { fired++; return 'x'; } });
  assert.throws(() => plan(accessor), { code: 'block' });
  const inner = { blocks: [] };
  const nested = fixture({ type: 'paragraph', content: inner });
  Object.defineProperty(inner, 'blocks', { enumerable: true, get() { fired++; return []; } });
  assert.throws(() => plan(nested), { code: 'binding-value' });
  assert.equal(fired, 0);
});

test('refuses functions and callable proxies before any trap fires, each by its own code', () => {
  const log = newLog();
  const callable = () => watched(function hostile() {}, log);
  assert.throws(() => plan(callable()), { code: 'field-state' });
  assert.throws(() => plan({ ...fixture({}), section: callable() }), { code: 'field-state' });
  assert.throws(() => plan({ ...fixture({}), doc: callable() }), { code: 'field-state' });
  const state = fixture({});
  assert.throws(() => plan(state, callable()), { code: 'field-label' });
  const blocks = { ...state, section: { id: 'canvas', blocks: [callable()] } };
  assert.throws(() => plan(blocks), { code: 'block' });
  const content = { blocks: [callable()] };
  assert.throws(() => plan(fixture({ type: 'paragraph', content })), { code: 'binding-value' });
  assert.throws(() => applyFieldCreation(state, callable()), { code: 'op' });
  assert.throws(() => undoFieldCreation(state, callable()), { code: 'op' });
  assert.equal(log.traps, 0);
});

test('refuses revoked proxies by name, and one reader met twice in a call fails the same way once', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => plan({ ...fixture({}), doc: proxy }), { code: 'field-state' });
  let thrown = 0;
  const throwing = new Proxy({}, { ownKeys() { thrown++; throw new Error('trap'); } });
  /** @type {unknown[]} */ const errors = [];
  withCall((call) => {
    for (let i = 0; i < 2; i++) {
      try {
        readOf(call, throwing, 'block');
      } catch (error) {
        errors.push(error);
      }
    }
  });
  assert.equal(thrown, 1);
  assert.equal(errors.length, 2);
  assert.equal(errors[0], errors[1]);
  assert.equal(/** @type {{ code: string }} */ (errors[0]).code, 'block');
  assert.throws(() => plan(fixture({}), throwing), { code: 'field-label' });
  assert.equal(thrown, 2);
});

test('refuses a callable proxy in a block slot no gesture uses, before any trap fires', () => {
  const log = newLog();
  const extra = watched(function hostile() {}, log);
  assert.throws(() => plan(fixture({ extra })), { code: 'binding-value' });
  assert.throws(() => plan(fixture({ extra: { deeper: [extra] } })), { code: 'binding-value' });
  assert.equal(log.traps, 0);
});

test('an empty slug never reads index 0 through a prototype', () => {
  let fired = 0;
  const proto = /** @type {Record<string, unknown>} */ (Object.prototype);
  try {
    Object.defineProperty(proto, '0', { configurable: true, get() { fired++; return '1'; } });
    assert.equal(plan(fixture({}), { label: '✨' }).field.name, 'field');
    assert.equal(plan(fixture({ heading: '✨✨' })).field.name, 'field');
  } finally {
    delete proto['0'];
  }
  assert.equal(fired, 0);
});

test('keeps an own undefined slot apart from a missing one', () => {
  const state = fixture({ binding: undefined });
  state.doc.title = undefined;
  assert.equal(plan(state).field.name, 'title_2');
  const absent = fixture({});
  assert.equal(plan(absent).field.name, 'title');
  assert.throws(() => plan(fixture({ binding: null })), { code: 'binding' });
});

test('reads null-prototype state, plans and applies on built-ins taken at load', () => {
  const state = fixture({});
  const bare = Object.assign(Object.create(null), {
    section: Object.assign(Object.create(null), { id: 'canvas',
      blocks: [Object.assign(Object.create(null), state.section.blocks[0])] }),
    schema: Object.assign(Object.create(null), { type: 'page', fields: [] }),
    doc: Object.create(null),
  });
  /** @type {[object, PropertyKey][]} */
  const names = [[Set.prototype, 'has'], [Set.prototype, 'add'], [String.prototype, 'trim'],
    [String.prototype, 'normalize'], [String.prototype, 'toLowerCase'], [RegExp.prototype, 'exec'],
    [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'defineProperty'],
    [Reflect, 'getPrototypeOf'], [Object, 'freeze'], [Object, 'create'], [Object, 'is'],
    [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'], [WeakSet.prototype, 'has'], [WeakSet.prototype, 'add'],
    [Map.prototype, 'set'], [globalThis, 'structuredClone']];
  const saved = names.map(([owner, key]) => /** @type {Record<PropertyKey, unknown>} */ (owner)[key]);
  let made, done, undone, late = 0;
  try {
    for (let i = 0; i < names.length; i++) {
      Object.defineProperty(names[i][0], names[i][1], { configurable: true, writable: true, value: () => late++ });
    }
    made = plan(bare, { label: 'Été' });
    done = applyFieldCreation(bare, made);
    undone = undoFieldCreation(done.state, done.inverse);
  } finally {
    for (let i = 0; i < names.length; i++) {
      Object.defineProperty(names[i][0], names[i][1], { configurable: true, writable: true, value: saved[i] });
    }
  }
  assert.equal(late, 0);
  assert.equal(Object.hasOwn(undone.state.doc, 'ete'), false);
  assert.equal(made.field.name, 'ete');
  assert.equal(done.state.doc.ete, 'Title');
  assert.equal(Object.getPrototypeOf(done.state.doc), null);
  assert.equal(done.state.schema.fields.length, 1);
});
