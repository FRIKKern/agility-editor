// implied-frame.js charges keys before it describes them, a list's length on every visit (cyclic and revoked ones
// included), and a copied list's holes; and after taking a frame out, nothing it copies still holds it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { takeOutImplied as takeOut } from './implied-frame.js';
import { MAX_DEPTH, MAX_VISITS, copy, read, reader } from './implied-frame-read.js';

/** Caller data past the declared types. @param {unknown} value @returns {never} */
const as = (value) => /** @type {never} */ (value);
/** @param {unknown} s @param {unknown} op */
const takeOutImplied = (s, op) => takeOut(as(s), as(op));
const OP = { frame: 'compact', implied: true };
/** @param {unknown} compact */
const section = (compact) => ({ layout: { frames: { wide: { ref: true, cols: 24 }, compact } } });

test('every own key is charged before any is described, so failing descriptors cannot dodge the budget', () => {
  const names = Array.from({ length: 1025 }, (_, i) => `k${i}`);
  let described = 0;
  /** @type {Record<string, unknown>} */ const places = {};
  for (let i = 0; i < 1024; i++) {
    places[`p${i}`] = new Proxy({}, {
      ownKeys: () => names,
      getOwnPropertyDescriptor() { described += 1; throw new Error('trap'); },
    });
  }
  assert.equal(takeOutImplied(section({ cols: 8, places }), OP), null);
  assert.ok(described < 1024, 'the call stops before it has asked every proxy');
  const r = reader();
  read(r, new Proxy({}, { ownKeys: () => names, getOwnPropertyDescriptor() { throw new Error('trap'); } }), 0);
  assert.equal(r.steps, 1 + 1025);
});

test('a cyclic list met again is charged its length one level deeper', () => {
  /** @type {unknown[]} */ const loop = [];
  loop.push(loop);
  assert.throws(() => copy(reader(), loop, MAX_DEPTH - 1), (e) => typeof e === 'object' && e !== null);
  const r = reader();
  const out = /** @type {unknown[]} */ (copy(r, loop, 0));
  assert.equal(out.length, 1, 'the cycle is left out, the length kept');
  assert.deepEqual(Object.keys(out), []);
  assert.equal(r.steps, 1 + (1 + 1 + 2) + 1 + 1 + (1 + 2 + 1) + 1, 'the revisit charges its visit, keys and length');
});

test('a revoked proxy is charged as a list, on its first visit and after', () => {
  const { proxy, revoke } = Proxy.revocable([1], {});
  revoke();
  const r = reader();
  assert.equal(read(r, proxy, 0), null);
  assert.equal(r.steps, 2);
  assert.equal(read(r, proxy, 0), null);
  assert.equal(r.steps, 4);
  assert.throws(() => read(reader(), proxy, MAX_DEPTH), (e) => typeof e === 'object' && e !== null);
});

test('a copied list is charged its length, so shared sparse lists cannot allocate past the budget', () => {
  const holes = new Array(MAX_VISITS / 4);
  assert.equal(takeOutImplied(section({ cols: 8, places: { a: holes, b: holes, c: holes, d: holes } }), OP), null);
  const r = reader();
  const out = /** @type {unknown[]} */ (copy(r, new Array(1000), 0));
  assert.equal(out.length, 1000);
  assert.ok(r.steps >= 1000);
  assert.equal(Object.getOwnPropertyDescriptor(out, 'length')?.writable, true);
});

test('places that are the frames record come back without the frame taken out, as a fresh read gives', () => {
  /** @type {Record<string, unknown>} */ const frames = { wide: { ref: true } };
  frames.compact = { cols: 8, places: frames };
  const out = takeOutImplied({ layout: { frames } }, OP);
  assert.deepEqual(out, { op: 'pin-frame', frame: 'compact', pin: null, places: { wide: { ref: true } } });
  /** @type {Record<string, unknown>} */ const held = { wide: { ref: true } };
  held.compact = { cols: 8, pin: held };
  assert.deepEqual(takeOutImplied({ layout: { frames: held } }, OP)?.pin, { wide: { ref: true } });
});
