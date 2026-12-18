// dropCopies reads its moves, each move and its effects as own data, once per call, and never throws on them.
// Every test here fails against the module that read them with plain reads, destructuring and Array.prototype.map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dropCopies } from './drag-copy.js';

/** Effects that record their calls; a copy's id is the block's id, the suffix and "c". */
function recorder() {
  const calls = [];
  return {
    calls,
    effects: {
      copy: (id, suffix) => { calls.push(['copy', id, suffix]); return `${id}${suffix}c`; },
      place: (id, area) => { calls.push(['place', id, area]); },
    },
  };
}

/** Runs dropCopies, and gives its selection and calls, or the error it threw. */
function run(moves, effects) {
  const r = recorder();
  try {
    return { selection: dropCopies('s1', moves, effects ?? r.effects), calls: r.calls };
  } catch (error) {
    return { threw: String(error), calls: r.calls };
  }
}

const ONE = { selection: { sid: 's1', bid: 'ac' }, calls: [['copy', 'a', '']] };
const NONE = { selection: { sid: 's1', bid: undefined }, calls: [] };

/** A proxy that counts its traps per key; get and has are counted too, so a plain read shows. */
function counted(target) {
  const counts = { describe: new Map(), get: 0 };
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      counts.describe.set(key, (counts.describe.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    get(t, key, receiver) { counts.get++; return Reflect.get(t, key, receiver); },
    has(t, key) { counts.get++; return Reflect.has(t, key); },
  });
  return { proxy, counts };
}

test('an inherited target is no target, and an inherited move is no move', () => {
  const holes = [{ id: 'a', target: null }];
  holes.length = 2;
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  let polluted, holed, group, setter = 0;
  try {
    /** @type {any} */ (Object.prototype).target = [9, 9, 9, 9];
    Array.prototype[1] = { id: 'x', target: null };
    polluted = run([{ id: 'a' }]);
    holed = run(holes);
    delete Array.prototype[1];
    // A setter on an index of Array.prototype: lists made here are filled past it. The effects log to a string.
    Object.defineProperty(Array.prototype, 0, { set() { setter++; }, configurable: true });
    let log = '';
    const effects = { copy: (id, suffix) => { log += `${id}${suffix};`; return `${id}${suffix}c`; }, place() {} };
    group = { selection: dropCopies('s1', [{ id: 'a', target: null }, { id: 'b', target: null }], effects), log };
  } finally {
    delete (/** @type {any} */ (Object.prototype)).target;
    delete Array.prototype[1];
    delete Array.prototype[0];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  assert.deepEqual(polluted, ONE);
  assert.deepEqual(holed, ONE);
  assert.deepEqual(group.selection, { sid: 's1', bid: 'a-0c', more: ['b-1c'] });
  assert.equal(setter, 0);
});

test('a getter is never called and holds nothing, on a move or on the effects', () => {
  let calls = 0;
  const id = { get id() { calls++; return 'a'; }, target: null };
  const target = { id: 'a', get target() { calls++; return [1, 1, 2, 2]; } };
  const r = recorder();
  const effects = { get copy() { calls++; return r.effects.copy; }, place: r.effects.place };
  assert.deepEqual(run([id]), NONE);
  assert.deepEqual(run([target]), ONE);
  assert.deepEqual(run([{ id: 'a', target: null }], effects), { selection: { sid: 's1', bid: undefined }, calls: [] });
  assert.equal(calls, 0);
});

test('a move with no string id is no move, and the suffixes count the moves that are', () => {
  assert.deepEqual(run([{ id: 1, target: null }, { id: Symbol('a'), target: null }, null, 'a']), NONE);
  assert.deepEqual(run([{ id: 'a', target: null }, { target: null }]), ONE);
});

test('a move given twice is read once, and a list once, through getOwnPropertyDescriptor only', () => {
  const move = counted({ id: 'a', target: [1, 1, 2, 2] });
  const list = counted([move.proxy, move.proxy]);
  const effects = counted(recorder().effects);
  const { selection } = run(list.proxy, effects.proxy);
  assert.deepEqual(selection, { sid: 's1', bid: 'a-0c', more: ['a-1c'] });
  assert.equal(move.counts.describe.get('id'), 1);
  assert.equal(move.counts.describe.get('target'), 1);
  assert.equal(list.counts.describe.get('length'), 1);
  assert.equal(effects.counts.describe.get('copy'), 1);
  assert.equal(move.counts.get + list.counts.get + effects.counts.get, 0);
});

test('a stateful proxy gives one answer per call', () => {
  let reads = 0;
  const ids = ['a', 'b', 'c'];
  const move = new Proxy({}, {
    getOwnPropertyDescriptor: (t, key) => key === 'id'
      ? { value: ids[reads++ % 3], enumerable: true, writable: true, configurable: true }
      : undefined,
  });
  assert.deepEqual(run([move, move]).calls, [['copy', 'a', '-0'], ['copy', 'a', '-1']]);
  assert.equal(reads, 1);
});

test('a revoked proxy or a throwing trap holds nothing and throws nothing', () => {
  const revoked = () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; };
  const revokedList = () => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy; };
  const throwing = new Proxy({ id: 'b' }, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const keys = new Proxy([{ id: 'b' }], { ownKeys() { throw new Error('trap'); } });
  assert.deepEqual(run(revokedList()), NONE);
  assert.deepEqual(run(keys), NONE);
  assert.deepEqual(run([{ id: 'a', target: null }], revoked()), NONE);
  assert.deepEqual(run([revoked(), { id: 'a', target: null }, throwing]), ONE);
  assert.deepEqual(run(undefined), NONE);
});

test('built-ins replaced after load change nothing', () => {
  const saved = {
    map: Array.prototype.map, slice: Array.prototype.slice, isArray: Array.isArray, apply: Reflect.apply,
    describe: Object.getOwnPropertyDescriptor, fnApply: Function.prototype.apply, fnCall: Function.prototype.call,
  };
  let got;
  try {
    Array.prototype.map = function () { return []; };
    Array.prototype.slice = function () { return ['z']; };
    /** @type {any} */ (Array).isArray = () => false;
    Reflect.apply = () => 'z';
    Object.getOwnPropertyDescriptor = () => undefined;
    Function.prototype.apply = function () { return 'z'; };
    Function.prototype.call = function () { return 'z'; };
    got = run([{ id: 'a', target: [1, 1, 2, 2] }, { id: 'b', target: null }]);
  } finally {
    Array.prototype.map = saved.map;
    Array.prototype.slice = saved.slice;
    Array.isArray = saved.isArray;
    Reflect.apply = saved.apply;
    Object.getOwnPropertyDescriptor = saved.describe;
    Function.prototype.apply = saved.fnApply;
    Function.prototype.call = saved.fnCall;
  }
  assert.deepEqual(got, {
    selection: { sid: 's1', bid: 'a-0c', more: ['b-1c'] },
    calls: [['copy', 'a', '-0'], ['place', 'a-0c', [1, 1, 2, 2]], ['copy', 'b', '-1']],
  });
});
