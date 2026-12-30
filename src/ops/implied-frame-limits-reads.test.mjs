// implied-frame.js reads through one reader per call: each object's keys and descriptors are asked once, a function is
// never asked, failures are cached, built-ins are taken at load, and work is bounded by a budget and a depth limit.
import assert from 'node:assert/strict';
import test from 'node:test';
import { storeImplied as store, takeOutImplied as takeOut } from './implied-frame.js';
import { MAX_DEPTH, charge, reader } from './implied-frame-read.js';

/** Caller data past the declared types. @param {unknown} value @returns {never} */
const as = (value) => /** @type {never} */ (value);
/** @param {unknown} s @param {unknown} n */
const storeImplied = (s, n) => store(as(s), n);
/** @param {unknown} s @param {unknown} op */
const takeOutImplied = (s, op) => takeOut(as(s), as(op));
const OP = { frame: 'compact', implied: true };
/** @param {unknown} compact @param {unknown} [wide] */
const section = (compact, wide = { ref: true, cols: 24 }) => ({ layout: { frames: { wide, compact } } });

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
