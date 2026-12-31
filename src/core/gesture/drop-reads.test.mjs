// drop.js reads the section, frames, places, derived boxes, snapshot, areas and drop state as own enumerable data,
// once per (object, key) per call, past any replaced built-in, and a hostile proxy reads as nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as drop from './drop.js';

// Typed loosely: these tests pass what no caller should.
const { areaOf, boxOf, dropOp } = /** @type {any} */ (drop);
const objectProto = /** @type {any} */ (Object.prototype);
const arrayProto = /** @type {any} */ (Array.prototype);
const arrays = /** @type {any} */ (Array);

const grid = () => ({ colStart: [0, 110, 220, 330], colEnd: [100, 210, 320, 430], pitch: 50, rg: 10 });
const pinned = () => ({ id: 's', layout: { frames: { wide: { cols: 4, places: { a: { area: [1, 1, 2, 3] } } } } } });

/** A proxy over `target` that counts every trap that reads a key (get, getOwnPropertyDescriptor, has). */
function counted(target) {
  const counts = new Map();
  const bump = (key) => counts.set(String(key), (counts.get(String(key)) ?? 0) + 1);
  const proxy = new Proxy(target, {
    get(t, key, r) { bump(key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { bump(key); return Reflect.getOwnPropertyDescriptor(t, key); },
    has(t, key) { bump(key); return Reflect.has(t, key); },
  });
  return { proxy, counts };
}

const hostile = () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, new Proxy({}, { get() { return () => { throw new Error('trap'); }; } }));
  return [proxy, throwing];
};

test('a key polluted onto Object.prototype is no frame, place, area or drop field', () => {
  try {
    objectProto.places = { a: { area: [9, 9, 9, 9] } };
    objectProto.b = { area: [7, 7, 8, 8] };
    objectProto.derived = { a: { area: [5, 5, 6, 6] } };
    const derivedFrame = { layout: { frames: { wide: { cols: 4 } } } };
    assert.deepEqual(areaOf(derivedFrame, 'wide', 'a', { a: { area: [1, 1, 2, 2] } }), [1, 1, 2, 2]);
    assert.throws(() => areaOf(pinned(), 'wide', 'b'), /b has no place in wide/);
    assert.throws(() => areaOf({ layout: { frames: {} } }, 'toString', 'a'), /toString is not a frame/);
    const op = dropOp({ sid: 's', frame: 'wide', id: 'a', orig: [1, 1, 2, 3], target: [2, 1, 3, 3] });
    assert.deepEqual(op, { op: 'place', section: 's', frame: 'wide', id: 'a', area: [2, 1, 3, 3] });
    assert.equal(Object.hasOwn(op, 'derived'), false);
  } finally {
    delete objectProto.places;
    delete objectProto.b;
    delete objectProto.derived;
  }
});

test('Array.prototype items never fill a hole in an area or a snapshot track', () => {
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  try {
    Array.prototype[1] = 1;
    // eslint-disable-next-line no-sparse-arrays
    const op = dropOp({ sid: 's', frame: 'wide', id: 'a', orig: [1, 1, 2, 3], target: [1, , 2, 3] });
    assert.notEqual(op, null);
    assert.equal(Object.hasOwn(op.area, 1), false);
    // eslint-disable-next-line no-sparse-arrays
    assert.ok(Number.isNaN(boxOf({ ...grid(), colStart: [0, , 220, 330] }, [1, 2, 2, 3]).x));
  } finally {
    delete Array.prototype[1];
    Object.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
});

test('a getter is never run and reads as absent', () => {
  let runs = 0;
  const getter = (value) => ({ enumerable: true, get() { runs += 1; return value; } });
  const place = Object.defineProperty({}, 'area', getter([1, 1, 2, 2]));
  assert.throws(() => areaOf({ layout: { frames: { wide: { places: { a: place } } } } }, 'wide', 'a'), /no place/);
  const m = Object.defineProperty(grid(), 'pitch', getter(50));
  assert.ok(Number.isNaN(boxOf(m, [1, 1, 2, 2]).y));
  const derived = { a: Object.defineProperty({ z: 1 }, 'area', getter([1, 1, 2, 2])) };
  const op = dropOp({ sid: 's', frame: 'compact', id: 'a', orig: [1, 1, 2, 2], target: [2, 1, 3, 2], derived });
  assert.deepEqual(op.derived, { a: { z: 1 } });
  const state = Object.defineProperty({ orig: [1, 1, 2, 2] }, 'target', getter([2, 1, 3, 2]));
  assert.equal(dropOp(state), null);
  assert.equal(runs, 0);
});

test('each (object, key) is read once per call, aliases included', () => {
  const area = counted([1, 1, 2, 3]);
  const same = dropOp({ sid: 's', frame: 'wide', id: 'a', orig: area.proxy, target: area.proxy });
  assert.equal(same, null);
  for (const [key, n] of area.counts) assert.equal(n, 1, `area ${key} read ${n} times`);
  assert.equal(area.counts.get('length'), 1);

  const track = counted([0, 110, 220]);
  const m = counted({ colStart: track.proxy, colEnd: track.proxy, pitch: 50, rg: 10 });
  const box = boxOf(m.proxy, [1, 1, 2, 2]);
  assert.deepEqual(box, { x: 0, y: 0, width: 0, height: 40 });
  for (const [key, n] of m.counts) assert.equal(n, 1, `snapshot ${key} read ${n} times`);
  assert.equal(track.counts.get('0'), 1);

  const shared = counted([1, 1, 2, 3]);
  assert.deepEqual(boxOf({ ...grid(), colStart: shared.proxy }, shared.proxy), { x: 1, y: 0, width: 209, height: 40 });
  for (const [key, n] of shared.counts) assert.equal(n, 1, `shared ${key} read ${n} times`);

  const section = counted({ layout: { frames: { wide: { places: { a: { area: [1, 1, 2, 2] } } } } } });
  assert.deepEqual(areaOf(section.proxy, 'wide', 'a'), [1, 1, 2, 2]);
  for (const [key, n] of section.counts) assert.equal(n, 1, `section ${key} read ${n} times`);
});

test('a stateful proxy cannot answer two ways inside one call', () => {
  let flips = 0;
  const shifty = new Proxy(grid(), {
    get(t, key) { return key === 'pitch' ? (flips += 1) * 50 : Reflect.get(t, key); },
    getOwnPropertyDescriptor(t, key) {
      if (key === 'pitch') return { value: (flips += 1) * 50, writable: true, enumerable: true, configurable: true };
      const base = grid();
      return Object.hasOwn(base, key) ? Reflect.getOwnPropertyDescriptor(base, key) : undefined;
    },
  });
  const { y, height } = boxOf(shifty, [2, 1, 4, 2]);
  assert.equal(height + 10, 2 * y);
  assert.equal(flips, 1);
});

test('replaced built-ins are never leaned on', () => {
  const saved = {
    every: Array.prototype.every, iterator: Array.prototype[Symbol.iterator], clone: globalThis.structuredClone,
    describe: Object.getOwnPropertyDescriptor, mapGet: Map.prototype.get, mapSet: Map.prototype.set,
    mapHas: Map.prototype.has, isArray: Array.isArray, hasOwn: Object.hasOwn,
  };
  try {
    arrayProto.every = () => true;
    Array.prototype[Symbol.iterator] = function* () {};
    globalThis.structuredClone = () => ({ forged: true });
    Object.getOwnPropertyDescriptor = () => undefined;
    Map.prototype.get = () => null;
    Map.prototype.set = function () { return this; };
    Map.prototype.has = () => true;
    arrays.isArray = () => false;
    Object.hasOwn = () => false;
    const area = areaOf(pinned(), 'wide', 'a');
    const derived = { a: { area: [1, 1, 2, 3] } };
    const op = dropOp({ sid: 's', frame: 'compact', id: 'a', orig: area, target: [2, 1, 3, 3], derived });
    const box = boxOf(grid(), area);
    Object.assign(Array.prototype, { every: saved.every });
    Array.prototype[Symbol.iterator] = saved.iterator;
    Object.assign(globalThis, { structuredClone: saved.clone });
    Object.getOwnPropertyDescriptor = saved.describe;
    Object.assign(Map.prototype, { get: saved.mapGet, set: saved.mapSet, has: saved.mapHas });
    Array.isArray = saved.isArray;
    Object.hasOwn = saved.hasOwn;
    assert.deepEqual(area, [1, 1, 2, 3]);
    assert.deepEqual(op, { op: 'place', section: 's', frame: 'compact', id: 'a', area: [2, 1, 3, 3],
      derived: { a: { area: [1, 1, 2, 3] } } });
    assert.notEqual(op.derived, derived);
    assert.deepEqual(box, { x: 0, y: 0, width: 210, height: 40 });
  } finally {
    Array.prototype.every = saved.every;
    Array.prototype[Symbol.iterator] = saved.iterator;
    globalThis.structuredClone = saved.clone;
    Object.getOwnPropertyDescriptor = saved.describe;
    Object.assign(Map.prototype, { get: saved.mapGet, set: saved.mapSet, has: saved.mapHas });
    Array.isArray = saved.isArray;
    Object.hasOwn = saved.hasOwn;
  }
});

test('a revoked or throwing proxy reads as nothing: a plain Error, null or NaN, never a trap throw', () => {
  for (const bad of hostile()) {
    assert.throws(() => areaOf(bad, 'wide', 'a'), (e) => e instanceof Error && /wide is not a frame/.test(e.message));
    const section = { layout: { frames: { wide: { places: { a: bad } } } } };
    assert.throws(() => areaOf(section, 'wide', 'a'), /a has no place in wide/);
    assert.equal(dropOp(bad), null);
    assert.equal(dropOp({ orig: bad, target: [1, 1, 2, 2] }), null);
    assert.equal(dropOp({ sid: 's', orig: [1, 1, 2, 2], target: [2, 1, 3, 2], derived: bad }), null);
    const box = boxOf(bad, bad);
    assert.ok(Object.values(box).every(Number.isNaN));
  }
});

test('a symbol where a number goes gives NaN, never a throw', () => {
  const box = boxOf({ ...grid(), pitch: Symbol('p'), rg: Symbol('g') }, [Symbol('r'), 1, 2, 2]);
  assert.ok(Number.isNaN(box.y) && Number.isNaN(box.height));
  assert.equal(box.x, 0);
});

test('derived boxes behind a proxy or with a __proto__ key are copied as own data', () => {
  const inner = { area: [1, 1, 2, 2] };
  const derived = new Proxy({ a: inner, b: inner }, {});
  Object.defineProperty(inner, '__proto__', { value: 1, enumerable: true, writable: true, configurable: true });
  const op = dropOp({ sid: 's', frame: 'compact', id: 'a', orig: [1, 1, 2, 2], target: [2, 1, 3, 2], derived });
  assert.equal(Object.getPrototypeOf(op.derived.a), Object.prototype);
  assert.equal(Object.getOwnPropertyDescriptor(op.derived.a, '__proto__').value, 1);
  assert.deepEqual(op.derived.a.area, [1, 1, 2, 2]);
  assert.equal(op.derived.a, op.derived.b);
  assert.notEqual(op.derived.a, inner);
});
