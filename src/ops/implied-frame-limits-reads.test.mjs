// implied-frame.js reads through one reader per call: each object's keys and descriptors are asked once, a function is
// never asked, failures are cached, built-ins are taken at load, and work is bounded by a budget and a depth limit.
import assert from 'node:assert/strict';
import test from 'node:test';
import { storeImplied as store, takeOutImplied as takeOut } from './implied-frame.js';
import { MAX_DEPTH, charge, copy, read, reader } from './implied-frame-read.js';

/** Caller data past the declared types. @param {unknown} value @returns {never} */
const as = (value) => /** @type {never} */ (value);
/** @param {unknown} s @param {unknown} n */
const storeImplied = (s, n) => store(as(s), n);
/** @param {unknown} s @param {unknown} op */
const takeOutImplied = (s, op) => takeOut(as(s), as(op));
const OP = { frame: 'compact', implied: true };
/** @param {unknown} compact @param {unknown} [wide] */
const section = (compact, wide = { ref: true, cols: 24 }) => ({ layout: { frames: { wide, compact } } });

/** A proxy that counts every trap it gets, by trap and key. @param {object} target
 * @param {Record<string, number>} counts @param {string} tag */
function counted(target, counts, tag) {
  /** @param {string} name @param {unknown} key */
  const hit = (name, key) => { const k = `${tag}.${name}.${String(key)}`; counts[k] = (counts[k] ?? 0) + 1; };
  return new Proxy(target, {
    ownKeys(t) { hit('ownKeys', ''); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { hit('describe', k); return Reflect.getOwnPropertyDescriptor(t, k); },
    get(t, k, r) { hit('get', k); return Reflect.get(t, k, r); },
    has(t, k) { hit('has', k); return Reflect.has(t, k); },
    getPrototypeOf(t) { hit('proto', ''); return Reflect.getPrototypeOf(t); },
  });
}

test('each own key is described once and no get, has or prototype trap runs', () => {
  /** @type {Record<string, number>} */ const counts = {};
  const wide = counted({ ref: true, cols: 24 }, counts, 'wide');
  const pin = counted({ by: 'edit' }, counts, 'pin');
  const frame = counted({ cols: 8, pin, places: {} }, counts, 'frame');
  const frames = counted({ wide, compact: frame }, counts, 'frames');
  const s = counted({ layout: counted({ frames }, counts, 'layout') }, counts, 'section');
  assert.deepEqual(takeOutImplied(s, counted({ ...OP }, counts, 'op')),
    { op: 'pin-frame', frame: 'compact', pin: { by: 'edit' }, places: {} });
  for (const [key, n] of Object.entries(counts)) {
    assert.equal(n, 1, key);
    assert.doesNotMatch(key, /\.(get|has|proto)\./, key);
  }
  assert.equal(counts['wide.describe.ref'], 1);
});

test('a function, a callable proxy included, is never asked anything', () => {
  let traps = 0;
  const callable = new Proxy(() => {}, new Proxy({}, { get: () => { traps += 1; return undefined; } }));
  assert.equal(takeOutImplied(section({ cols: 8 }), callable), null);
  assert.equal(takeOutImplied(callable, OP), null);
  assert.equal(storeImplied({ layout: { frames: callable } }, 'compact'), false);
  assert.equal(takeOutImplied(section({ cols: 8, pin: callable }), OP), null);
  assert.equal(takeOutImplied(section({ cols: 8 }, callable), OP), null);
  assert.equal(traps, 0);
  const r = reader();
  assert.equal(read(r, () => {}, 0), null);
});

test('an object a trap makes unreadable is asked once per call, and a failed list still charges its length', () => {
  let asked = 0;
  const bad = new Proxy({}, { ownKeys() { asked += 1; throw new Error('trap'); } });
  assert.equal(takeOutImplied(section(bad, bad), OP), null);
  assert.equal(asked, 1, 'wide and compact are the same failed object');
  const r = reader(), list = new Proxy([1], { ownKeys() { throw new Error('trap'); } });
  assert.equal(read(r, list, 0), null);
  const before = r.steps;
  assert.equal(read(r, list, 0), null);
  assert.equal(r.steps - before, 2, 'one visit and the length, on a cached failure too');
  assert.throws(() => read(r, list, MAX_DEPTH), (e) => e === r.stop, 'its length is charged one level deeper');
});

test('memo hits are charged their keys and a list its length at one level deeper', () => {
  const r = reader(), list = [1, 2], record = { a: 1, [Symbol('s')]: 2 };
  read(r, list, 0);
  read(r, record, 0);
  const before = r.steps;
  read(r, list, 0);
  assert.equal(r.steps - before, 1 + 3 + 1, 'visit, 0, 1 and length keys, and the length step');
  read(r, record, 0);
  assert.equal(r.steps - before, 5 + 1 + 2, 'a symbol key is charged too');
  assert.throws(() => read(r, list, MAX_DEPTH), (e) => e === r.stop);
  assert.notEqual(reader().stop, r.stop, 'each reader has its own stop token');
});

test('built-ins replaced after load change no answer', () => {
  const saved = [[Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'defineProperty'],
    [Reflect, 'deleteProperty'], [Array, 'isArray'], [Object, 'hasOwn'], [WeakMap.prototype, 'get'],
    [WeakMap.prototype, 'set'], [WeakMap.prototype, 'has'], [Array.prototype, 'push']].map(([o, k]) => {
    const owner = /** @type {Record<string, unknown>} */ (o), key = /** @type {string} */ (k), was = owner[key];
    owner[key] = () => { throw new Error('replaced'); };
    return () => { owner[key] = was; };
  });
  try {
    const s = section({ cols: 8, pin: { by: 'edit' }, places: { a: [1, 2] } });
    assert.deepEqual(takeOutImplied(s, OP), { op: 'pin-frame', frame: 'compact', pin: { by: 'edit' },
      places: { a: [1, 2] } });
    const t = { layout: { frames: { wide: { ref: true } } } };
    assert.equal(storeImplied(t, 'compact'), true);
    assert.deepEqual(Object.getOwnPropertyDescriptor(t.layout.frames, 'compact')?.value, { cols: 8 });
  } finally {
    for (const put of saved) put();
  }
});

test('a list keeps trailing holes with a writable length, and is read in index order under reversed keys', () => {
  const holes = [1, , ,];
  const reversed = new Proxy([1, 2, 3], { ownKeys: (t) => Reflect.ownKeys(t).reverse() });
  const out = takeOutImplied(section({ cols: 8, places: { holes, reversed } }), OP);
  const places = /** @type {Record<string, unknown[]>} */ (out?.places);
  assert.equal(places.holes.length, 3);
  assert.deepEqual(Object.keys(places.holes), ['0']);
  const length = Object.getOwnPropertyDescriptor(places.holes, 'length');
  assert.equal(length?.writable, true);
  assert.equal(length?.configurable, false);
  assert.deepEqual(places.reversed, [1, 2, 3]);
  const r = reader();
  assert.deepEqual(copy(r, new Proxy([5, 6, 7, 8], { ownKeys: (t) => Reflect.ownKeys(t).reverse() }), 0),
    [5, 6, 7, 8]);
  assert.ok(r.steps > 4 + 6, 'sort comparisons are charged');
});

test('a list whose length is unreadable is left out of the copy, and cycles and functions are dropped', () => {
  const lying = new Proxy([1], { getOwnPropertyDescriptor(t, k) {
    if (k === 'length') throw new Error('trap');
    return Reflect.getOwnPropertyDescriptor(t, k);
  } });
  /** @type {Record<string, unknown>} */ const places = { lying, f() {}, n: 1 };
  places.self = places;
  assert.deepEqual(takeOutImplied(section({ cols: 8, places }), OP)?.places, { n: 1 });
});

test('a shared DAG with 2^40 paths stops the call with its empty answer, and the next call starts fresh', () => {
  /** @type {object} */ let node = { leaf: 1 };
  for (let i = 0; i < 40; i++) node = { a: node, b: node };
  const s = section({ cols: 8, places: node });
  assert.equal(takeOutImplied(s, OP), null);
  assert.ok(!Object.hasOwn(s.layout.frames, 'compact'), 'the frame is taken out first, as before');
  assert.deepEqual(takeOutImplied(section({ cols: 8 }), OP), { op: 'pin-frame', frame: 'compact', pin: null,
    places: null });
});

test('nesting past MAX_DEPTH stops the call, a scalar included, and nesting below it does not', () => {
  /** @param {number} n */
  const chain = (n) => { let v = /** @type {unknown} */ (1); for (let i = 0; i < n; i++) v = { n: v }; return v; };
  const ok = MAX_DEPTH - 4;
  assert.notEqual(takeOutImplied(section({ cols: 8, places: chain(ok) }), OP), null);
  assert.equal(takeOutImplied(section({ cols: 8, places: chain(ok + 1) }), OP), null, 'the scalar is too deep');
  assert.equal(takeOutImplied(section({ cols: 8, places: chain(10_000) }), OP), null, 'no stack overflow');
  const r = reader();
  assert.throws(() => charge(r, 1, MAX_DEPTH + 1), (e) => e === r.stop);
});

test('a frames record whose keys come from Object.prototype is no frames record', () => {
  Object.defineProperty(Object.prototype, 'frames', { value: { wide: { ref: true } }, configurable: true });
  try {
    assert.equal(storeImplied({ layout: {} }, 'compact'), false);
  } finally {
    delete (/** @type {Record<string, unknown>} */ (Object.prototype)).frames;
  }
  assert.equal(storeImplied(section(undefined, null), 'compact'), false);
  assert.equal(storeImplied({ layout: { frames: [{ ref: true }] } }, 'compact'), false, 'frames that are a list');
});
