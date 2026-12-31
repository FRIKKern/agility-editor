// The history reads what callers hand it as own data: options, gesture ops, snapshots and typing edits. A key the
// caller left out never comes from Object.prototype, a hole never from Array.prototype, no getter or trap result is
// used, and what a proxy makes unreadable is refused as a HistoryError before either stack changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack, HistoryError, PERSON } from './stack.js';
import { coalesceTyping, runTransaction } from './batch.js';
import { OpRefused } from '../ops/place.js';

/** Numbers as sections: an op adds itself, and its inverse takes it away. */
const apply = (/** @type {any} */ section, /** @type {any} */ op) => ({ section: section + op, inverse: -op });
const SEL = { section: 's1', ids: ['a'] };
const FORGED = { section: 's1', ids: ['forged'] };

/** Runs `body` with `values` set on `proto`, then deletes them and restores Array.prototype's length.
 * @param {object} proto @param {Record<PropertyKey, unknown>} values @param {() => void} body */
function polluted(proto, values, body) {
  for (const key of Reflect.ownKeys(values))
    Object.defineProperty(proto, key, { value: values[key], configurable: true, writable: true });
  try {
    body();
  } finally {
    for (const key of Reflect.ownKeys(values)) delete (/** @type {any} */ (proto))[key];
    /** @type {any} */ (Array.prototype).length = 0;
  }
}

/** A proxy whose every trap throws, and a revoked one. */
const throwing = () => new Proxy({}, new Proxy({}, { get: () => () => { throw undefined; } }));
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

test('createStack takes no apply or limit from Object.prototype', () => {
  polluted(Object.prototype, { limit: 0, apply: () => ({ section: 'hijacked', inverse: 0 }) }, () => {
    const h = createStack({ apply });
    assert.equal(h.gesture(1, 'one', [2]).section, 3);
    assert.equal(h.steps().length, 1);
    // With no apply given, the arrangement verbs refuse an unknown op; Object.prototype's apply would take it.
    assert.throws(() => createStack().gesture({}, 'unknown', [{ op: 'unknown' }]), OpRefused);
  });
});

test('a limit that coerces is refused up front, not after a step is pushed', () => {
  let coerced = 0;
  const limit = { [Symbol.toPrimitive]() { coerced++; throw new Error('coerced'); } };
  assert.throws(() => createStack({ apply, limit: /** @type {any} */ (limit) }), RangeError);
  for (const bad of /** @type {any[]} */ ([-1, 1.5, NaN, '2', null]))
    assert.throws(() => createStack({ apply, limit: bad }), RangeError);
  assert.equal(coerced, 0);
  assert.equal(createStack({ apply, limit: undefined }).gesture(0, 'one', [1]).section, 1);
  assert.equal(createStack({ apply, limit: Infinity }).gesture(0, 'one', [1]).section, 1);
});

test('begin, commit and gesture take no actor, text or selection from Object.prototype', () => {
  polluted(Object.prototype, { actor: 'intruder', text: true, selection: FORGED, before: FORGED, after: FORGED },
    () => {
      const h = createStack({ apply });
      h.select(SEL);
      h.begin('typed');
      h.record(-1);
      assert.deepEqual(h.commit(), { label: 'typed', actor: PERSON, before: SEL, after: SEL });
      const g = h.gesture(0, 'moved', [1]);
      assert.deepEqual(g.step, { label: 'moved', actor: PERSON, before: SEL, after: SEL });
      assert.deepEqual(h.undo(1).selection, SEL); // a text step would bring back no selection
    });
});

test('a getter in options never runs and a hostile proxy is refused as a HistoryError', () => {
  let ran = 0;
  const getter = { get actor() { ran++; return 'agent'; } };
  const h = createStack({ apply });
  for (const options of [getter, throwing(), revoked()]) {
    assert.throws(() => h.begin('x', options), HistoryError);
    assert.throws(() => h.gesture(0, 'x', [1], options), HistoryError);
    assert.throws(() => createStack(options), HistoryError);
  }
  assert.equal(ran, 0);
  assert.equal(h.isOpen(), false);
  assert.equal(h.steps().length, 0);
});

test('gesture ops: a hole never takes Array.prototype, and a spoofed length is never walked', () => {
  polluted(Array.prototype, { 0: 100 }, () => {
    const h = createStack({ apply });
    assert.throws(() => h.gesture(0, 'holed', [, 1]), HistoryError);
    assert.equal(h.isOpen(), false);
  });
  let reads = 0;
  const spoofed = new Proxy([1], { get: (t, k) => {
    if (k === '1') throw new Error('walked past the own keys');
    return k === 'length' ? (reads++, 2 ** 32 - 1) : Reflect.get(t, k);
  },
    getOwnPropertyDescriptor: (t, k) => k === 'length'
      ? { value: 2 ** 32 - 1, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, k) });
  const h = createStack({ apply });
  assert.throws(() => h.gesture(0, 'spoofed', spoofed), HistoryError);
  assert.equal(reads, 0);
  assert.equal(h.steps().length, 0);
});

test('restoreSnapshot reads its sides and entries as own data and refuses before changing either stack', () => {
  const entry = { label: 'one', actor: PERSON, text: false, before: null, after: SEL, ops: [-1] };
  const h = createStack({ apply });
  h.gesture(0, 'kept', [5]);
  polluted(Object.prototype, { redo: [entry], text: true }, () => {
    assert.throws(() => h.restoreSnapshot(/** @type {any} */ ({ undo: [entry] })), HistoryError);
    assert.deepEqual(h.names('undo'), ['kept']);
    const untexted = /** @type {any} */ ({ label: 'x', actor: PERSON, ops: [1] });
    assert.throws(() => h.restoreSnapshot({ undo: [untexted], redo: [] }), HistoryError);
  });
  polluted(Array.prototype, { 0: entry }, () => {
    assert.throws(() => h.restoreSnapshot({ undo: [, entry], redo: [] }), HistoryError);
    assert.throws(() => h.restoreSnapshot({ undo: [{ ...entry, ops: [, -1] }], redo: [] }), HistoryError);
  });
  for (const bad of [throwing(), revoked(), { undo: revoked(), redo: [] }, { get undo() { return []; }, redo: [] }])
    assert.throws(() => h.restoreSnapshot(/** @type {any} */ (bad)), HistoryError);
  assert.deepEqual(h.names('undo'), ['kept']);
  h.restoreSnapshot(Object.assign(Object.create(null), { undo: [entry], redo: [] }));
  assert.deepEqual(h.undo(1), { section: 0, selection: null, label: 'one', actor: PERSON });
});

test('typing takes no window, actor, label or selection from Object.prototype', () => {
  polluted(Object.prototype, { windowMs: 1e12, actor: 'intruder', label: 'Forged', selection: FORGED }, () => {
    const h = createStack({ apply });
    const typing = coalesceTyping(h, { apply });
    let s = typing.update(0, 1, { blockId: 'b', field: 'f', at: 0 });
    s = typing.update(s, 1, { blockId: 'b', field: 'f', at: 10_000 });
    typing.flush();
    assert.equal(s, 2);
    assert.deepEqual(h.steps().map(({ label, actor, after }) => ({ label, actor, after })),
      [{ label: 'Typed', actor: PERSON, after: null }, { label: 'Typed', actor: PERSON, after: null }]);
  });
});

test('typing refuses unreadable options and edits as a HistoryError, and never runs a getter', () => {
  let ran = 0;
  const h = createStack({ apply });
  for (const bad of [throwing(), revoked(), { get apply() { ran++; return apply; } }])
    assert.throws(() => coalesceTyping(h, /** @type {any} */ (bad)), HistoryError);
  const typing = coalesceTyping(h, { apply });
  for (const bad of [throwing(), revoked(), { blockId: 'b', field: 'f', at: 0, get actor() { ran++; return 'x'; } }])
    assert.throws(() => typing.update(0, 1, /** @type {any} */ (bad)), HistoryError);
  assert.equal(ran, 0);
  assert.equal(h.isOpen(), false);
  assert.equal(runTransaction(h, 0, 'after', [1]).section, 1);
});
