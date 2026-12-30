// drop.js reads the section, frames, places, derived boxes, snapshot, areas and drop state as own enumerable data,
// once per (object, key) per call, past any replaced built-in, and a hostile proxy reads as nothing.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as drop from './drop.js';

// Typed loosely: these tests pass what no caller should.
const { areaOf, boxOf, dropOp } = /** @type {any} */ (drop);

const grid = () => ({ colStart: [0, 110, 220, 330], colEnd: [100, 210, 320, 430], pitch: 50, rg: 10 });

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
