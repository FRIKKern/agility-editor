// One reader per call: built-ins taken at load, each key described once, a record's keys charged before any is
// described, refusals kept so a value met again runs no trap, and a read budget and depth cap past which nothing
// more is read. Defaults stand in for undefined only, and what main accepted reads the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack, HistoryError, PERSON } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';

/** @typedef {import('./typing-batch.js').Options} Options */
/** @typedef {import('./typing-batch.js').TypingEdit} TypingEdit */
/** @typedef {{ title: string }} Doc */

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });
/** @param {unknown} value @returns {Options} */
const asOptions = (value) => /** @type {Options} */ (value);
/** @param {unknown} value @returns {TypingEdit} */
const asEdit = (value) => /** @type {TypingEdit} */ (value);
const DOC = { title: 'Draft' };

/** A proxy over `target` that counts each trap by name and key, in order. @param {object} target
 * @param {(keys: (string | symbol)[]) => (string | symbol)[]} [order] */
function counted(target, order = (keys) => keys) {
  /** @type {string[]} */ const log = [];
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { log.push('ownKeys'); return order(Reflect.ownKeys(t)); },
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
    has(t, key) { log.push(`has:${String(key)}`); return Reflect.has(t, key); },
    getPrototypeOf(t) { log.push('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
  return { proxy, log };
}

/** @param {object} values @param {() => void} run */
function polluted(values, run) {
  const keys = Object.keys(values);
  try {
    for (const key of keys) {
      const value = Reflect.get(values, key);
      Object.defineProperty(Object.prototype, key, { value, writable: true, configurable: true });
    }
    run();
  } finally {
    for (const key of keys) Reflect.deleteProperty(Object.prototype, key);
  }
}

test('built-ins replaced after load change no read and no batch', () => {
  const saved = /** @type {[object, PropertyKey][]} */ ([
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'ownKeys'], [Reflect, 'defineProperty'], [Reflect, 'apply'],
    [Reflect, 'getPrototypeOf'], [Reflect, 'construct'], [Object, 'hasOwn'], [Object, 'create'], [Array, 'isArray'],
    [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'], [Map.prototype, 'get'], [Map.prototype, 'has'],
    [Map.prototype, 'set'], [Number, 'isFinite'], [Number, 'isSafeInteger'], [String.prototype, 'slice'],
    [String.prototype, 'trim'], [Array.prototype, 'every'], [Array.prototype, 'some'], [RegExp.prototype, 'test'],
    [RegExp.prototype, 'exec'], [Array.prototype, Symbol.iterator],
  ]).map(([owner, key]) => /** @type {[object, PropertyKey, unknown]} */ ([owner, key, Reflect.get(owner, key)]));
  const stack = createStack({ apply }), set = Reflect.set, count = saved.length;
  const boom = () => { throw new Error('replaced built-in ran'); };
  /** @type {unknown} */ let step = null;
  try {
    for (let i = 0; i < count; i++) set(saved[i][0], saved[i][1], boom);
    const typing = createTypingBatcher({ apply, stack, windowMs: 100 });
    const one = typing.update(DOC, EDIT, 0);
    typing.update(one, { ...EDIT, before: 'Draft a', after: 'Draft ab' }, 10);
    step = typing.flush();
  } finally {
    for (let i = 0; i < count; i++) set(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.equal(/** @type {{ label: string }} */ (step).label, 'Typed');
  assert.equal(stack.steps().length, 1);
});

test('each key is described once in a call, a shared or cyclic value too, and no get trap runs', () => {
  const stack = createStack({ apply });
  const options = counted({ ...stack, apply });
  Reflect.defineProperty(options.proxy, 'stack', { value: options.proxy, enumerable: true, configurable: true });
  options.log.length = 0;
  const typing = createTypingBatcher(asOptions(options.proxy));
  const keys = Reflect.ownKeys(stack).length + 2;
  assert.equal(options.log.filter((entry) => entry === 'ownKeys').length, 1);
  assert.equal(options.log.filter((entry) => entry.startsWith('describe:')).length, keys);
  assert.equal(options.log.filter((entry) => entry.startsWith('get:')).length, 0);
  const edit = counted({ ...EDIT, section: { title: 'same' } });
  const typed = typing.update(DOC, asEdit(edit.proxy), 0);
  assert.equal(typed.title, 'Draft a');
  const shared = createTypingBatcher({ stack: createStack({ apply }),
    apply: () => /** @type {{ section: unknown, inverse: unknown }} */ (/** @type {unknown} */ (edit.proxy)) });
  edit.log.length = 0;
  assert.deepEqual(shared.update(DOC, asEdit(edit.proxy), 0), { title: 'same' });
  assert.deepEqual(edit.log, ['getPrototypeOf', 'ownKeys', 'describe:sectionId', 'describe:blockId',
    'describe:field', 'describe:before', 'describe:after', 'describe:section']);
});

test('keys are described in the order the record lists them, reversed too, and the batch matches main', () => {
  const reverse = (/** @type {(string | symbol)[]} */ keys) => keys.slice().reverse();
  const edit = counted({ ...EDIT }, reverse);
  const stack = createStack({ apply });
  const options = counted({ windowMs: 50, maxChars: 8, splitOnNewline: true, apply, stack }, reverse);
  const typing = createTypingBatcher(asOptions(options.proxy));
  assert.deepEqual(options.log.slice(2), ['describe:stack', 'describe:apply', 'describe:splitOnNewline',
    'describe:maxChars', 'describe:windowMs']);
  assert.equal(typing.update(DOC, asEdit(edit.proxy), 0).title, 'Draft a');
  assert.deepEqual(edit.log.slice(2), ['describe:after', 'describe:before', 'describe:field', 'describe:blockId',
    'describe:sectionId']);
  typing.update({ title: 'Draft a' }, { ...EDIT, before: 'Draft a', after: 'Draft ab' }, 10);
  typing.update({ title: 'Draft ab' }, { ...EDIT, before: 'Draft ab', after: 'Draft ab\n' }, 20);
  assert.deepEqual(stack.steps().map((step) => step.label), ['Typed', 'Typed']);
  assert.equal(stack.steps()[1].actor, PERSON);
});

test('getters are refused unrun: in options, a stack method, an edit and an apply result', () => {
  let runs = 0;
  const getter = () => { runs++; return 'x'; };
  const stack = createStack({ apply });
  const options = Object.defineProperty({ apply, stack }, 'maxChars', { get: getter, enumerable: true });
  assert.throws(() => createTypingBatcher(options), /plain data/);
  const hostile = Object.defineProperty({ ...stack }, 'begin', { get: getter, enumerable: true });
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: hostile })), /apply function and a history/);
  const typing = createTypingBatcher({ apply, stack });
  const edit = Object.defineProperty({ ...EDIT }, 'actor', { get: getter, enumerable: true });
  assert.throws(() => typing.update(DOC, edit, 0), /plain data/);
  const rich = createTypingBatcher({ stack: createStack({ apply }),
    apply: () => /** @type {{ section: unknown, inverse: unknown }} */ (
      Object.defineProperty({ inverse: null }, 'section', { get: getter }))});
  assert.throws(() => rich.update(DOC, EDIT, 0),
    (error) => error instanceof TypeError && /readable/.test(error.message));
  assert.equal(runs, 0);
});

test('Object.prototype never supplies a stack method or an apply result section', () => {
  const stack = createStack({ apply });
  const fn = () => false;
  polluted({ isOpen: fn, begin: fn, record: fn, commit: fn }, () => {
    assert.throws(() => createTypingBatcher(asOptions({ apply, stack: {} })), /apply function and a history/);
  });
  class Inherited { isOpen() { return false; } begin() {} record() {} commit() {} }
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: new Inherited() })), /history stack/);
  const bare = createTypingBatcher({ stack, apply: () => ({ inverse: null, section: undefined }) });
  polluted({ section: 'EVIL' }, () => assert.equal(bare.update(DOC, EDIT, 0), undefined));
  const missing = createTypingBatcher({ stack: createStack({ apply }),
    apply: () => /** @type {{ section: unknown, inverse: unknown }} */ (/** @type {unknown} */ ({})) });
  polluted({ section: 'EVIL' }, () => assert.equal(missing.update(DOC, EDIT, 0), undefined));
});

test('an apply result is read as main reads it: own data, null refused, a primitive with no section', () => {
  const thrown = new Error('trap');
  /** @param {unknown} result */
  const typingWith = (result) => createTypingBatcher({ stack: createStack({ apply }),
    apply: () => /** @type {{ section: unknown, inverse: unknown }} */ (result) });
  for (const result of [null, undefined, () => ({}),
    new Proxy({ section: 1 }, { getOwnPropertyDescriptor() { throw thrown; } })]) {
    assert.throws(() => typingWith(result).update(DOC, EDIT, 0),
      (error) => error !== thrown && error instanceof TypeError && /readable/.test(error.message));
  }
  assert.equal(typingWith(7).update(DOC, EDIT, 0), undefined);
  const result = counted({ section: { title: 'ok' }, inverse: null });
  assert.deepEqual(typingWith(result.proxy).update(DOC, EDIT, 0), { title: 'ok' });
  assert.deepEqual(result.log, ['describe:section']);
});

test('lists and odd records are refused before their keys are listed', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher({ apply, stack });
  const list = counted([]), protoList = counted(Object.setPrototypeOf({ ...EDIT }, Array.prototype));
  const objectList = counted(Object.setPrototypeOf([], Object.prototype));
  for (const value of [list, protoList, objectList]) {
    assert.throws(() => typing.update(DOC, asEdit(value.proxy), 0), /plain data/);
    assert.throws(() => createTypingBatcher(asOptions(value.proxy)), /plain data/);
    assert.equal(value.log.includes('ownKeys'), false);
  }
  const { proxy, revoke } = Proxy.revocable({ ...EDIT }, {});
  revoke();
  assert.throws(() => typing.update(DOC, asEdit(proxy), 0), /plain data/);
  assert.equal(typing.flush(), null);
});

test('defaults stand in for undefined only, never for an explicit null', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher(asOptions({ apply, stack, windowMs: undefined, maxChars: undefined,
    splitOnNewline: undefined }));
  typing.update(DOC, { ...EDIT, actor: undefined }, 0);
  assert.equal(/** @type {{ actor: string }} */ (typing.flush()).actor, PERSON);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, windowMs: null })), RangeError);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, maxChars: null })), RangeError);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, splitOnNewline: null })), TypeError);
  assert.throws(() => typing.update(DOC, asEdit({ ...EDIT, actor: null }), 0), /names its section/);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: { ...stack, commit: null } })), /history stack/);
});

test('stack methods are read once, when the batcher is made', () => {
  const stack = createStack({ apply });
  const own = { ...stack };
  const typing = createTypingBatcher({ apply, stack: own });
  own.begin = () => { throw new Error('replaced'); };
  own.isOpen = () => true;
  typing.update(DOC, EDIT, 0);
  assert.equal(/** @type {{ label: string }} */ (typing.flush()).label, 'Typed');
  stack.begin('open', {});
  assert.throws(() => createTypingBatcher({ apply, stack }).update(DOC, EDIT, 0), HistoryError);
});
