// A transaction, a batch and typing read a stack's methods once as its own data, read apply results and undo steps by
// their own data, and lean only on built-ins taken at load: a getter, a proxy trap, Object.prototype or a replaced
// Number, Array or error built-in changes nothing, and what a trap makes unreadable is a fresh HistoryError.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coalesceTyping, createBatch, runTransaction } from './batch.js';
import { createStack, HistoryError, PERSON } from './stack.js';

/** Numbers as sections: an op adds itself, and its inverse takes it away. */
const apply = (/** @type {any} */ section, /** @type {any} */ op) => ({ section: section + op, inverse: -op });
const EDIT = { blockId: 'b', field: 'f' };
const SEL = { section: 's1', ids: ['a', 'b'] };

/** A proxy whose every trap throws, a revoked one, and one whose get trap counts its runs. */
const throwing = () => new Proxy({}, new Proxy({}, { get: () => () => { throw new Error('trap'); } }));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** Runs `body` with `key` on `owner` replaced by `value`, then puts the original back.
 * @template T @param {any} owner @param {PropertyKey} key @param {unknown} value @param {() => T} body @returns {T} */
function swapped(owner, key, value, body) {
  const saved = Object.getOwnPropertyDescriptor(owner, key);
  try {
    Object.defineProperty(owner, key, { value, writable: true, configurable: true });
    return body();
  } finally {
    if (saved) Object.defineProperty(owner, key, saved);
    else delete owner[key];
  }
}

/** @param {unknown} error */
const refused = (error) => error instanceof HistoryError && !/trap/.test(String(error));

test('Object.prototype never lends a stack method', () => {
  let ran = 0;
  const planted = () => { ran++; return { section: 'forged', step: null }; };
  swapped(Object.prototype, 'gesture', planted, () => {
    assert.throws(() => runTransaction(/** @type {any} */ ({}), 0, 'x', [1]), refused);
    assert.throws(() => createBatch(/** @type {any} */ ({}), 0, 'x'), refused);
  });
  swapped(Object.prototype, 'commit', planted, () => {
    const { commit, ...rest } = createStack({ apply });
    assert.throws(() => coalesceTyping(/** @type {any} */ (rest), { apply }), refused);
  });
  assert.equal(ran, 0);
});

test('a stack getter never runs, and a hostile stack is a fresh HistoryError', () => {
  let ran = 0;
  const stack = createStack({ apply });
  const getter = { ...stack, get gesture() { ran++; return stack.gesture; },
    get commit() { ran++; return stack.commit; } };
  for (const bad of [getter, throwing(), revoked(), null, undefined, 1]) {
    assert.throws(() => runTransaction(/** @type {any} */ (bad), 0, 'x', [1]), refused);
    assert.throws(() => createBatch(/** @type {any} */ (bad), 0, 'x'), refused);
    assert.throws(() => coalesceTyping(/** @type {any} */ (bad), { apply }), refused);
  }
  assert.equal(ran, 0);
});

test('typing reads its stack methods once, so a method swapped later never runs', () => {
  const stack = createStack({ apply });
  const typing = coalesceTyping(stack, { apply });
  let ran = 0;
  const swap = () => { ran++; return null; };
  Object.assign(stack, { commit: swap, begin: swap, record: swap, isOpen: swap, undo: swap });
  const section = typing.update(typing.update(0, 1, { ...EDIT, at: 0 }), 2, { ...EDIT, at: 10 });
  assert.equal(section, 3);
  assert.equal(typing.flush()?.actor, PERSON);
  assert.equal(typing.undo(section)?.section, 0);
  assert.equal(ran, 0);
});

test('an apply result is read by its own data, and an unreadable one is a fresh HistoryError', () => {
  let gets = 0;
  const proxied = (/** @type {any} */ s, /** @type {any} */ op) =>
    new Proxy({ section: s + op, inverse: -op }, { get() { gets++; return 'EVIL'; } });
  const stack = createStack({ apply });
  const typing = coalesceTyping(stack, { apply: proxied });
  assert.equal(typing.update(0, 1, { ...EDIT, at: 0 }), 1);
  assert.equal(gets, 0);
  typing.flush();
  let ran = 0;
  const hostile = [() => ({ get section() { ran++; return 1; }, inverse: -1 }), throwing, revoked, () => null];
  for (const result of hostile) {
    const typed = coalesceTyping(stack, { apply: result });
    assert.throws(() => typed.update(0, 1, { ...EDIT, at: 0 }), refused);
    assert.equal(stack.isOpen(), false);
  }
  assert.equal(ran, 0);
});

test('an undo step is read by its own data: a getter never runs, a hostile one is refused', () => {
  let ran = 0;
  const stack = createStack({ apply });
  const steps = [{ section: 0, get selection() { ran++; return SEL; } }, throwing(), revoked()];
  for (const step of steps) {
    const typing = coalesceTyping(/** @type {any} */ ({ ...stack, undo: () => step, redo: () => step }), { apply });
    assert.throws(() => typing.undo(1), refused);
    assert.throws(() => typing.redo(1), refused);
  }
  assert.equal(ran, 0);
});

test('a replaced Number.isFinite or Array.prototype.every changes no run', () => {
  const stack = createStack({ apply });
  const typing = swapped(Number, 'isFinite', () => false, () => coalesceTyping(stack, { apply, windowMs: 100 }));
  const section = swapped(Number, 'isFinite', () => false, () => swapped(Array.prototype, 'every', () => false,
    () => typing.update(typing.update(0, 1, { ...EDIT, at: 0, selection: SEL }), 2,
      { ...EDIT, at: 10, selection: structuredClone(SEL) })));
  assert.equal(section, 3);
  typing.flush();
  assert.equal(stack.steps().length, 1);
});

test('a batch keeps its ops by definition: no Array.prototype push or index setter runs', () => {
  let ran = 0;
  const stack = createStack({ apply });
  const batch = createBatch(stack, 0, 'Added');
  const push = Array.prototype.push;
  try {
    Object.defineProperty(Array.prototype, '0', { set() { ran++; }, configurable: true });
    swapped(Array.prototype, 'push', function () { ran++; return 0; }, () => swapped(Reflect, 'defineProperty',
      () => { throw new Error('replaced'); }, () => batch.add(1).add(2)));
  } finally {
    delete Array.prototype[/** @type {any} */ ('0')];
    assert.equal(Array.prototype.push, push);
  }
  assert.equal(ran, 0);
  assert.deepEqual(batch.commit(), { section: 3, step: stack.steps()[0] });
  assert.throws(() => batch.add(3), refused);
});

test('errors are built from the constructors taken at load', () => {
  const Saved = RangeError, SavedError = Error;
  const fake = function Fake() { return { fake: true }; };
  const stack = createStack({ apply });
  swapped(globalThis, 'RangeError', fake, () => swapped(globalThis, 'Error', fake, () => {
    assert.throws(() => coalesceTyping(stack, { apply, windowMs: -1 }), Saved);
    assert.throws(() => coalesceTyping(stack, { apply }).update(0, 1, { ...EDIT, at: NaN }), Saved);
    assert.throws(() => runTransaction(/** @type {any} */ ({}), 0, 'x', []), HistoryError);
  }));
  assert.equal(globalThis.RangeError, Saved);
  assert.equal(globalThis.Error, SavedError);
});
