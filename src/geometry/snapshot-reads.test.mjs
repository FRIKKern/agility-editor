// A grid and its track lists are read as own data: no prototype, getter or trap decides a track, an edge or a gap.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot as snapshotOf } from './snapshot.js';
import { snapRow } from './snap.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} grid */
const snapshot = (grid) => snapshotOf(/** @type {any} */ (grid));

const EMPTY = { cols: [], rows: [], cg: 0, rg: 0, colStart: [], colEnd: [], rowMin: Infinity, pitch: Infinity };

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back last.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
  has() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('a hole in a track list is no track, and Array.prototype never fills it', () => {
  polluted(Array.prototype, 1, 5, () => {
    // eslint-disable-next-line no-sparse-arrays
    const m = snapshot({ left: 0, cols: [40, , 40], rows: [20, , 30], columnGap: 10, rowGap: 8 });
    assert.deepEqual(m.cols, []);
    assert.deepEqual(m.colStart, []);
    assert.deepEqual(m.colEnd, []);
    assert.deepEqual(m.rows, []);
    assert.equal(m.pitch, Infinity);
  });
});

test('a getter on a track or a grid field never runs, even with Object.prototype.value planted', () => {
  let runs = 0;
  const cols = [40, 40];
  Object.defineProperty(cols, 0, { get() { runs += 1; return 40; }, enumerable: true });
  const grid = { cols, rows: [20], columnGap: 10 };
  Object.defineProperty(grid, 'left', { get() { runs += 1; return 100; }, enumerable: true });
  polluted(Object.prototype, 'value', 7, () => {
    const m = snapshot(grid);
    assert.equal(runs, 0);
    assert.deepEqual(m.cols, []);
    assert.deepEqual(m.colStart, []);
  });
});

test('a field Object.prototype supplies is not the grid\'s', () => {
  polluted(Object.prototype, 'columnGap', 50, () => {
    polluted(Object.prototype, 'left', 100, () => {
      const m = snapshot({ cols: [40, 40], rows: [20] });
      assert.equal(m.cg, 0);
      assert.deepEqual(m.colStart, [0, 40]);
      assert.deepEqual(m.colEnd, [40, 80]);
    });
  });
});

test('a track or a gap that is no finite number is not measured', () => {
  const words = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: '5', rowGap: '8' });
  assert.equal(words.cg, 0);
  assert.equal(words.rg, 0);
  assert.deepEqual(words.colStart, [0, 40]);
  assert.equal(words.pitch, 20);
  for (const bad of ['40', NaN, Infinity, null, {}]) {
    const m = snapshot({ left: 0, cols: [40, bad], rows: [bad], columnGap: 10 });
    assert.deepEqual(m.cols, [], String(bad));
    assert.deepEqual(m.colStart, [], String(bad));
    assert.deepEqual(m.rows, [], String(bad));
    assert.equal(m.rowMin, Infinity, String(bad));
  }
  assert.deepEqual(snapshot({ left: Infinity, cols: [40], rows: [20] }).colStart, [0]);
  const list = snapshot({ left: 0, cols: { 0: 40, length: 1 }, rows: [20] });
  assert.deepEqual(list.colStart, []);
});

test('edges that overflow to Infinity give no columns', () => {
  const max = Number.MAX_VALUE;
  for (const grid of [
    { left: 0, cols: [max, max], rows: [20] },
    { left: max, cols: [max], rows: [20] },
    { left: 0, cols: [max, 1], rows: [20], columnGap: max },
  ]) {
    const m = snapshot(grid);
    assert.deepEqual(m.cols, []);
    assert.deepEqual(m.colStart, []);
    assert.deepEqual(m.colEnd, []);
  }
  assert.equal(snapshot({ left: 0, cols: [], rows: [max], rowGap: max }).pitch, Infinity);
});

test('a gap after the last column is never added, so it cannot overflow the edges', () => {
  const max = Number.MAX_VALUE;
  const m = snapshot({ left: 0, cols: [max], rows: [20], columnGap: max });
  assert.deepEqual(m.cols, [max]);
  assert.deepEqual(m.colStart, [0]);
  assert.deepEqual(m.colEnd, [max]);
  const two = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: 10 });
  assert.deepEqual(two.colStart, [0, 50]);
  assert.deepEqual(two.colEnd, [40, 90]);
});

test('a long row list is measured without spreading it into a call', () => {
  const rows = new Array(1_000_000).fill(30);
  rows[500_000] = 12;
  const m = snapshot({ left: 0, cols: [40], rows, columnGap: 0, rowGap: 4 });
  assert.equal(m.rowMin, 12);
  assert.equal(m.pitch, 16);
});

test('replaced Array.prototype members do not change what is measured', () => {
  const grid = () => ({ left: 10, cols: [40, 40], rows: [30, 20], columnGap: 10, rowGap: 8 });
  /** @param {ReturnType<typeof snapshot>} m */
  const check = (m) => {
    assert.deepEqual(m.colStart, [10, 60]);
    assert.deepEqual(m.colEnd, [50, 100]);
    assert.equal(m.pitch, 28);
  };
  polluted(Array.prototype, 'push', function push() { return 0; }, () => check(snapshot(grid())));
  polluted(Array.prototype, 'map', function map() { throw new Error('map'); }, () => check(snapshot(grid())));
  polluted(Array.prototype, Symbol.iterator, function* none() { /* nothing */ }, () => check(snapshot(grid())));
});

test('a proxy track list is read through its own descriptors, never its get trap', () => {
  let gets = 0;
  const cols = new Proxy([40, 40], { get(t, k, r) { gets += 1; return Reflect.get(t, k, r); } });
  const m = snapshot({ left: 0, cols, rows: [20], columnGap: 10 });
  assert.equal(gets, 0);
  assert.deepEqual(m.colStart, [0, 50]);
  assert.deepEqual(m.colEnd, [40, 90]);
});

test('no grid, a throwing proxy or a revoked proxy reads as no grid instead of throwing', () => {
  for (const grid of [null, undefined, 7, throwing({}), revoked()]) assert.deepEqual(snapshot(grid), EMPTY);
  for (const list of [throwing([40]), revoked()]) {
    const m = snapshot({ left: 0, cols: list, rows: list, columnGap: 10, rowGap: 8 });
    assert.deepEqual(m, { ...EMPTY, cg: 10, rg: 8 });
  }
});

test('one list given as both cols and rows is read once, and both see the same tracks', () => {
  let lengths = 0, items = 0;
  const list = new Proxy([40], {
    getOwnPropertyDescriptor(t, k) {
      const entry = Reflect.getOwnPropertyDescriptor(t, k);
      if (k === 'length') lengths += 1;
      if (k === '0' && entry) entry.value = ++items * 40;
      return entry;
    },
  });
  const m = snapshot({ left: 0, cols: list, rows: list, columnGap: 10, rowGap: 8 });
  assert.equal(lengths, 1);
  assert.equal(items, 1);
  assert.deepEqual(m.cols, [40]);
  assert.deepEqual(m.rows, [40]);
  assert.notEqual(m.cols, m.rows);
  assert.equal(m.pitch, 48);
});

test('a negative track or gap is not measured, and the row step is never 0 or below', () => {
  const m = snapshot({ left: 0, cols: [-10, 0], rows: [0] });
  assert.deepEqual(m.cols, []);
  assert.deepEqual(m.colEnd, []);
  assert.deepEqual(m.rows, [0]);
  assert.equal(m.pitch, Infinity);
  assert.equal(snapRow(m, 1, 1), 1);
  assert.equal(snapRow(m, 1, 0), 1);
  const gaps = snapshot({ left: 0, cols: [0, 40], rows: [10, 10], columnGap: -5, rowGap: -10 });
  assert.equal(gaps.cg, 0);
  assert.equal(gaps.rg, 0);
  assert.deepEqual(gaps.colStart, [0, 0]);
  assert.deepEqual(gaps.colEnd, [0, 40]);
  assert.equal(gaps.pitch, 10);
  assert.equal(snapRow(gaps, 1, 25), 4);
  assert.equal(snapshot({ left: 0, cols: [40], rows: [5], rowGap: -0 }).pitch, 5);
});
