// One reader per call: a callable is never read, each descriptor is asked once, a list is read in index order, a
// huge or lying list stops within the call's own budget, and a failure is remembered. Every fixture is synthetic.
import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshot as snapshotOf } from './snapshot.js';
import { MAX_STEPS } from './snapshot-read.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} grid */
const snapshot = (grid) => snapshotOf(/** @type {never} */ (grid));

const EMPTY = { cols: [], rows: [], cg: 0, rg: 0, colStart: [], colEnd: [], rowMin: Infinity, pitch: Infinity };

/** A proxy over `target` that counts every trap it runs. @param {object} target @param {{ n: number }} count */
function counted(target, count) {
  /** @type {ProxyHandler<object>} */ const handler = {};
  for (const name of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply']) {
    Object.defineProperty(handler, name, { value: (/** @type {unknown[]} */ ...args) => {
      count.n += 1;
      return Reflect.apply(/** @type {(...a: unknown[]) => unknown} */ (Reflect[/** @type {'get'} */ (name)]),
        undefined, args);
    } });
  }
  return new Proxy(target, handler);
}

test('a callable grid or track list is never read: no trap runs and it is no grid', () => {
  const count = { n: 0 };
  const fn = Object.assign(() => 0, { left: 5, cols: [40], rows: [20] });
  assert.deepEqual(snapshot(counted(fn, count)), EMPTY);
  assert.deepEqual(snapshot(fn), EMPTY);
  const listy = counted(Object.assign(() => 0, { 0: 40 }), count);
  const m = snapshot({ left: 0, cols: listy, rows: listy, columnGap: 10 });
  assert.deepEqual(m, { ...EMPTY, cg: 10 });
  assert.equal(count.n, 0);
});

test('each grid field and the key list are asked once per call, and only the fields a grid has', () => {
  /** @type {Record<string, number>} */ const asked = {};
  let keys = 0;
  const grid = new Proxy({ left: 4, cols: [10, 10], rows: [6], columnGap: 2, rowGap: 1, extra: 1 }, {
    ownKeys(t) { keys += 1; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) {
      asked[String(k)] = (asked[String(k)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
    get() { throw new Error('a get trap ran'); },
  });
  const m = snapshot(grid);
  assert.deepEqual(m.colStart, [4, 16]);
  assert.equal(m.pitch, 7);
  assert.equal(keys, 1);
  assert.deepEqual(asked, { left: 1, cols: 1, rows: 1, columnGap: 1, rowGap: 1 });
});

test('tracks are read in index order even when a proxy lists its keys backwards', () => {
  /** @type {string[]} */ const order = [];
  const cols = new Proxy([10, 20, 30], {
    ownKeys(t) { return Reflect.ownKeys(t).reverse(); },
    getOwnPropertyDescriptor(t, k) { order.push(String(k)); return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  const m = snapshot({ left: 0, cols, rows: [5] });
  assert.deepEqual(m.cols, [10, 20, 30]);
  assert.deepEqual(m.colStart, [0, 10, 30]);
  assert.deepEqual(order, ['length', '0', '1', '2']);
});

test('a length longer than the own keys allow is a hole: no item is asked for', () => {
  let items = 0;
  const cols = new Proxy([], {
    getOwnPropertyDescriptor(t, k) {
      if (k === 'length') return { value: 0xfffffffe, writable: true, enumerable: false, configurable: false };
      items += 1;
      return { value: 1, writable: true, enumerable: true, configurable: true };
    },
  });
  const started = Date.now();
  assert.deepEqual(snapshot({ left: 0, cols, rows: [5] }).cols, []);
  assert.equal(items, 0);
  assert.ok(Date.now() - started < 5000);
});

test('a list too long for the budget reads as no grid, and the next call measures normally', () => {
  // Its keys, items, copy and two edges per column cost more than MAX_STEPS.
  const huge = new Array(Math.ceil(MAX_STEPS / 4) + 1).fill(1);
  const started = Date.now();
  assert.deepEqual(snapshot({ left: 0, cols: huge, rows: [20], columnGap: 3, rowGap: 2 }), EMPTY);
  assert.ok(Date.now() - started < 20000);
  const m = snapshot({ left: 0, cols: [40, 40], rows: [20], columnGap: 10, rowGap: 2 });
  assert.deepEqual(m.colStart, [0, 50]);
  assert.equal(m.pitch, 22);
});

test('a list shared as cols and rows that revokes itself mid-read keeps what it read first', () => {
  const { proxy, revoke } = Proxy.revocable([40, 40], {
    getOwnPropertyDescriptor(t, k) {
      const entry = Reflect.getOwnPropertyDescriptor(t, k);
      if (k === '1') revoke();
      return entry;
    },
  });
  const m = snapshot({ left: 0, cols: proxy, rows: proxy, columnGap: 10, rowGap: 8 });
  assert.deepEqual(m.cols, [40, 40]);
  assert.deepEqual(m.rows, [40, 40]);
  assert.equal(m.pitch, 48);
});

test('a trap that throws on a later field makes the whole grid unreadable, and its error never escapes', () => {
  const grid = new Proxy({ left: 4, cols: [10], rows: [6], columnGap: 2, rowGap: 1 }, {
    getOwnPropertyDescriptor(t, k) {
      if (k === 'rowGap') throw new Error('trap');
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  assert.deepEqual(snapshot(grid), EMPTY);
  const once = { n: 0 };
  const list = new Proxy([10], { ownKeys() { once.n += 1; throw new Error('trap'); } });
  const m = snapshot({ left: 0, cols: list, rows: list, rowGap: 1 });
  assert.deepEqual(m, { ...EMPTY, rg: 1 });
  assert.equal(once.n, 1);
});

test('names planted on Object.prototype do not reach the reader\'s own records', () => {
  const planted = ['fail', 'list', 'tracks', 'data', 'enumerable', 'value', 'count'];
  for (const key of planted) {
    Object.defineProperty(Object.prototype, key, { value: true, configurable: true, writable: true });
  }
  try {
    const m = snapshot({ left: 1, cols: [10, 10], rows: [4], columnGap: 1, rowGap: 1 });
    assert.deepEqual(m.colStart, [1, 12]);
    assert.equal(m.pitch, 5);
  } finally {
    for (const key of planted) delete Object.prototype[/** @type {keyof object} */ (key)];
  }
});

test('a primitive visit is charged too: a grid that spends the budget to the last step reads as no grid', () => {
  // Five grid keys plus one more: 12 steps for the grid, 3n + 3 for n columns, 1 for the null rows, 2n for the edges.
  const n = (MAX_STEPS + 1 - 16) / 5;
  assert.ok(Number.isInteger(n));
  const cols = new Array(n).fill(1);
  const m = snapshot({ left: 0, columnGap: 0, rowGap: 0, cols, rows: null, extra: 1 });
  // Lengths, not lists: a failing diff of n columns would take minutes to print.
  assert.equal(m.cols.length, 0);
  assert.equal(m.colStart.length, 0);
  assert.equal(m.colEnd.length, 0);
});

test('the gaps are read before the track lists, as before', () => {
  const target = { left: 0, columnGap: 2, rowGap: 1, cols: [10, 10], rows: [5] };
  const grid = new Proxy(target, {
    getOwnPropertyDescriptor(t, k) {
      if (k === 'cols') target.columnGap = 9;
      return Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  assert.deepEqual(snapshot(grid).colStart, [0, 12]);
});

test('a track list that is no array is never asked for its keys', () => {
  const rows = [5];
  let keys = 0;
  const cols = new Proxy({}, { ownKeys(t) { keys += 1; rows[0] = 88; return Reflect.ownKeys(t); } });
  const m = snapshot({ left: 0, cols, rows });
  assert.deepEqual(m.rows, [5]);
  assert.deepEqual(m.cols, []);
  assert.equal(keys, 0);
});
