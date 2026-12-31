// keyArea, placeOpFor and createKeyLift read sections, targets, keys, areas, boxes and fx once per call as own data:
// one proxy passed as both target and key is asked once, no prototype or own getter supplies a value, a trap or a
// revoked proxy is the one TypeError, a cycle or a list with holes is refused, the read budget and depth cap are
// their own RangeErrors, and built-ins replaced after load change nothing. A class getter (a KeyboardEvent's) runs
// once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack } from '../../history/stack.js';
import { createKeyLift, keyArea, placeOpFor } from './lift.js';
import { MAX_DEPTH, MAX_VISITS, TOO_DEEP, TOO_MANY, UNREADABLE } from './lift-read.js';

/** @type {Function} */ const opFor = placeOpFor;
/** @type {Function} */ const areaOf = keyArea;
/** @type {Function} */ const keyLift = createKeyLift;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, call = Reflect.apply, slice = Array.prototype.slice;

/** @typedef {Record<string, unknown> & { layout: { frames: Record<string, Record<string, unknown>> } }} Section */
const fresh = () => /** @type {Section} */ ({
  type: 'section', id: 's1', blocks: [{ type: 'heading', id: 'h1', heading: 'Welcome' }, { type: 'image', id: 'img' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
    wide: { cols: 24, ref: true, places: { h1: { area: [2, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
    compact: { cols: 8 } } },
});
const H1 = { frame: 'wide', id: 'h1' }, RIGHT = { key: 'ArrowRight' };
const unreadable = (/** @type {unknown} */ e) => e instanceof TypeError && e.message === UNREADABLE;

/** Runs `fn` with each [obj, key, descriptor] set, then puts back what was there, an array's length too.
 * @param {[object, PropertyKey, PropertyDescriptor][]} list @param {() => unknown} fn @returns {unknown} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const obj = list[0][0], k = list[0][1], entry = list[0][2], was = describe(obj, k);
  const length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, k, entry.get ? { configurable: true, get: entry.get }
    : { configurable: true, writable: true, value: entry.value });
  try {
    return patched(call(slice, list, [1]), fn);
  } finally {
    if (was) define(obj, k, was);
    else delete obj[k];
    if (length) define(obj, 'length', length);
  }
}

/** A proxy over `target` that counts each trap per key. */
function counted(/** @type {object} */ target) {
  /** @type {Record<string, number>} */ const n = { __proto__: null };
  const bump = (/** @type {string} */ name) => { n[name] = (n[name] ?? 0) + 1; };
  const proxy = new Proxy(target, {
    get(t, k, r) { bump(`get:${String(k)}`); return Reflect.get(t, k, r); },
    getOwnPropertyDescriptor(t, k) { bump(`describe:${String(k)}`); return Reflect.getOwnPropertyDescriptor(t, k); },
    ownKeys(t) { bump('keys'); return Reflect.ownKeys(t); },
    getPrototypeOf(t) { bump('proto'); return Reflect.getPrototypeOf(t); },
    has(t, k) { bump(`has:${String(k)}`); return Reflect.has(t, k); },
  });
  return { proxy, n, reset: () => { for (const k of Object.keys(n)) delete n[k]; } };
}
const most = (/** @type {Record<string, number>} */ n) => Math.max(0, ...Object.values(n));
// A history that never reads the section, so the counts are lift.js's own.
const stub = { isOpen: () => false, gesture: (/** @type {unknown} */ section) => ({ section, step: null }) };
const gets = (/** @type {Record<string, number>} */ n) => Object.keys(n).filter((k) => k.startsWith('get:'));

test('one proxy as target and key is read once per call, each call on its own', () => {
  const both = counted({ frame: 'wide', id: 'h1', key: 'ArrowRight' });
  for (let round = 0; round < 2; round++) {
    both.reset();
    const op = opFor(fresh(), both.proxy, both.proxy);
    assert.deepEqual(op.area, [2, 3, 5, 17]);
    assert.equal(both.n.keys, 1, 'one key list');
    assert.equal(most(both.n), 1, 'each descriptor and the prototype once');
    assert.deepEqual(gets(both.n), [], 'no get runs');
  }
  const section = counted(fresh()), area = counted([2, 2, 5, 16]);
  for (let round = 0; round < 2; round++) {
    section.reset();
    const keys = keyLift({ history: stub }), r = keys.press(section.proxy, H1, RIGHT);
    assert.deepEqual(r.op.area, [2, 3, 5, 17]);
    assert.equal(most(section.n), 1, 'press reads the section once');
    assert.deepEqual(gets(section.n), []);
    area.reset();
    assert.deepEqual(areaOf(area.proxy, 'ArrowDown', false, 24), [3, 2, 6, 16]);
    assert.equal(most(area.n), 1, 'length and each index once');
  }
});

test('a KeyboardEvent-like class getter runs once per call; an own getter never runs', () => {
  let runs = 0;
  class Ev { get key() { runs++; return 'ArrowRight'; } get shiftKey() { runs++; return false; } }
  const keys = keyLift({ history: createStack() });
  assert.deepEqual(keys.press(fresh(), H1, new Ev()).op.area, [2, 3, 5, 17]);
  assert.equal(runs, 2, 'key and shiftKey once each');
  runs = 0;
  assert.deepEqual(opFor(fresh(), H1, new Ev()).area, [2, 3, 5, 17]);
  assert.equal(runs, 2);
  const own = { get key() { runs++; return 'ArrowRight'; } };
  runs = 0;
  assert.equal(opFor(fresh(), H1, own), null);
  assert.equal(runs, 0);
});

test('Object.prototype and Array.prototype supply nothing', () => {
  const on = (/** @type {unknown} */ value) => ({ get: () => value });
  patched([[Object.prototype, 'shiftKey', on(true)], [Object.prototype, 'places', on({ h1: { area: [1, 1, 2, 2] } })],
    [Object.prototype, 'derived', on(1)]], () => {
    assert.deepEqual(opFor(fresh(), H1, RIGHT).area, [2, 3, 5, 17], 'no inherited shift');
    assert.equal(opFor(fresh(), { frame: 'compact', id: 'h1' }, RIGHT), null, 'no inherited places');
  });
  patched([[Array.prototype, 3, { value: 99, writable: true }]], () => {
    assert.equal(areaOf([2, 2, 5], 'ArrowRight', false, 24), null, 'a short area takes no index from the prototype');
  });
});

test('built-ins replaced after load change nothing', () => {
  const bad = { value: () => { throw new SavedError('replaced'); }, writable: true }, s = fresh();
  const apply = (/** @type {unknown} */ section) => ({ section, inverse: 0 });
  const keys = keyLift({ history: createStack(), apply });
  assert.equal(keys.press(s, H1, { key: ' ' }).signal, 'lift');
  patched([[Math, 'max', bad], [Math, 'min', bad], [Array.prototype, 'every', bad], [Array.prototype, 'find', bad],
    [Array.prototype, 'push', bad], [Array.prototype, 'filter', bad], [Array, 'isArray', bad],
    [Object, 'hasOwn', bad], [Reflect, 'ownKeys', bad], [Reflect, 'getOwnPropertyDescriptor', bad],
    [Number, 'isInteger', bad], [WeakMap.prototype, 'get', bad], [Array.prototype, Symbol.iterator, bad]], () => {
    assert.deepEqual(opFor(s, H1, RIGHT).area, [2, 3, 5, 17]);
    assert.deepEqual(opFor(s, { frame: 'compact', id: 'h1' }, RIGHT, () => ({ h1: { area: [1, 1, 2, 3] } })).area,
      [1, 2, 2, 4]);
    assert.deepEqual(keys.press(s, H1, { key: 'ArrowDown', shiftKey: true }).op.area, [2, 2, 6, 16], 'a lifted resize');
    assert.deepEqual(areaOf([1, 3, 2, 4], 'ArrowLeft', false, 8), [1, 2, 2, 3]);
  });
});

test('traps, revoked proxies and lists that are not whole are the one TypeError', () => {
  const thrower = new Proxy({}, {
    get() { throw new SavedError('get'); }, ownKeys() { throw new SavedError('keys'); },
    getOwnPropertyDescriptor() { throw new SavedError('describe'); }, getPrototypeOf() { throw new SavedError('p'); },
  });
  const r = Proxy.revocable({}, {});
  r.revoke();
  const holed = [2, 2, 5, 16];
  holed[Symbol('extra')] = 1;
  const sparse = [2, , 5, 16]; // eslint-disable-line no-sparse-arrays
  for (const run of [() => opFor(r.proxy, H1, RIGHT), () => opFor(fresh(), H1, thrower),
    () => opFor(fresh(), r.proxy, RIGHT),
    () => areaOf(holed, 'ArrowRight', false, 24), () => areaOf(sparse, 'ArrowRight', false, 24),
    () => keyLift(r.proxy), () => keyLift({ history: thrower }),
    () => keyLift({ history: createStack() }).press(fresh(), H1, r.proxy)]) {
    assert.throws(run, unreadable);
  }
  const lying = fresh();
  lying.layout.frames.wide.places = { h1: { area: [2, 2, 5, 16] }, get img() { throw new SavedError('getter'); } };
  assert.deepEqual(opFor(lying, H1, RIGHT).area, [2, 3, 5, 17], 'an own getter is left unread');
});

test('derived boxes: a cycle is refused, a shared chain copies once, the budget and depth are their own errors', () => {
  const compact = { frame: 'compact', id: 'h1' }, place = { area: [1, 1, 3, 9] };
  const cyclic = { h1: place, loop: {} };
  cyclic.loop.back = cyclic;
  assert.throws(() => opFor(fresh(), compact, { key: 'ArrowDown' }, () => cyclic), unreadable);
  /** @type {Record<string, unknown>} */ let chain = { end: true };
  for (let i = 0; i < 64; i++) chain = { a: chain, b: chain };
  const shared = opFor(fresh(), compact, { key: 'ArrowDown' }, () => ({ h1: place, chain }));
  assert.deepEqual(shared.area, [2, 1, 4, 9]);
  assert.equal(shared.derived.chain.a, shared.derived.chain.b, 'a shared object is copied once');
  const wide = { h1: place };
  for (let i = 0; i < MAX_VISITS; i++) wide[`k${i}`] = 0;
  assert.throws(() => opFor(fresh(), compact, { key: 'ArrowDown' }, () => wide),
    { name: 'RangeError', message: TOO_MANY });
  const many = new Proxy({ h1: place }, {
    ownKeys: () => { const keys = []; for (let i = 0; i <= MAX_VISITS; i++) keys.push(Symbol(i)); return keys; },
  });
  let caught;
  try { opFor(fresh(), compact, { key: 'ArrowDown' }, () => many); } catch (e) { caught = e; }
  assert.ok(caught instanceof RangeError && caught.message === TOO_MANY, 'symbol keys count, past the trap catch');
  /** @type {Record<string, unknown>} */ let deep = {};
  for (let i = 0; i < MAX_DEPTH + 8; i++) deep = { deep };
  assert.throws(() => opFor(fresh(), compact, { key: 'ArrowDown' }, () => ({ h1: place, deep })),
    { name: 'RangeError', message: TOO_DEEP });
});

test('Array.prototype is left as it was', () => {
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.getOwnPropertyNames(Object.prototype).includes('shiftKey'), false);
});
