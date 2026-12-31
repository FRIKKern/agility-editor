// keepsShape, ratioOf and shapeRows read their input as own data: no prototype, getter or throwing proxy supplies a
// value, each (object, key) is read once per call even when objects are shared, and built-ins replaced after load
// change nothing. Grid: 12 columns of 40 px with 10 px gaps (column c from (c - 1) * 50), row pitch 30, row gap 10.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsShape, ratioOf, shapeRows } from './resize-ratio.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const colStart = Array.from({ length: 12 }, (_, i) => i * 50);
const colEnd = Array.from({ length: 12 }, (_, i) => i * 50 + 40);
const grid = () => ({ cols: [], rows: [], cg: 10, rg: 10, colStart, colEnd, rowMin: 20, pitch: 30 });

/** Runs `fn` with `obj[key]` set to `value`, then puts back what was there, an array's length too. */
function patched(obj, key, value, fn) {
  const was = describe(obj, key), length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, key, { value, writable: true, configurable: true });
  try {
    return fn();
  } finally {
    if (was) define(obj, key, was);
    else delete obj[key];
    if (length) define(obj, 'length', length);
  }
}

/** A proxy that counts every get and own-property read per key. */
function counted(target) {
  const n = Object.create(null);
  const bump = (k) => { n[String(k)] = (n[String(k)] || 0) + 1; };
  const proxy = new Proxy(target, {
    get: (t, k, r) => (bump(k), Reflect.get(t, k, r)),
    getOwnPropertyDescriptor: (t, k) => (bump(k), Reflect.getOwnPropertyDescriptor(t, k)),
  });
  return { proxy, n };
}
const once = (n) => Object.entries(n).filter(([, c]) => c > 1).map(([k]) => k);

const thrower = () => new Proxy({}, {
  get() { throw new Error('get'); },
  getOwnPropertyDescriptor() { throw new Error('describe'); },
  has() { throw new Error('has'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

test('a prototype gives keepsShape and ratioOf nothing', () => {
  const keeps = patched(Object.prototype, 'shiftKey', true, () => keepsShape({}, 'se'));
  const ratio = patched(Object.prototype, 'height', 50, () => ratioOf(/** @type {any} */ ({ width: 100 })));
  assert.equal(keeps, false);
  assert.equal(ratio, 0);
});

test('a prototype gives shapeRows no pitch and no track past the list', () => {
  const m = grid();
  delete m.pitch;
  const noPitch = patched(Object.prototype, 'pitch', 30, () => shapeRows(m, 1, [2, 1, 3, 3], 'se'));
  const past = patched(Array.prototype, 12, 600, () => shapeRows(grid(), 1, [2, 1, 3, 14], 'se'));
  const area = /** @type {any} */ ([2, 1, 3]);
  const short = patched(Array.prototype, 3, 3, () => shapeRows(grid(), 1, area, 'se'));
  assert.deepEqual(noPitch, [2, 1, 3, 3]);
  assert.deepEqual(past, [2, 1, 3, 14]);
  assert.deepEqual(short, [NaN, NaN, NaN, NaN]);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 12) || Object.hasOwn(Array.prototype, 3), false);
});

test('a getter is never run and supplies nothing', () => {
  let runs = 0;
  const e = { get shiftKey() { runs++; return true; } };
  const rect = { width: 100, get height() { runs++; return 50; } };
  const m = grid();
  Object.defineProperty(m, 'pitch', { enumerable: true, get() { runs++; return 30; } });
  const area = [2, 1, 3, 3];
  Object.defineProperty(area, 2, { enumerable: true, get() { runs++; return 3; } });
  assert.equal(keepsShape(e, 'se'), false);
  assert.equal(ratioOf(rect), 0);
  assert.deepEqual(shapeRows(m, 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ (area), 'se'), [2, 1, NaN, 3]);
  assert.equal(runs, 0);
});

test('a throwing or revoked proxy reads as no value and never throws', () => {
  assert.equal(keepsShape(/** @type {any} */ (thrower()), 'se'), false);
  assert.equal(ratioOf(/** @type {any} */ (thrower())), 0);
  assert.deepEqual(shapeRows(/** @type {any} */ (thrower()), 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ (thrower()), 'se'), [NaN, NaN, NaN, NaN]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ (revoked()), 'se'), [NaN, NaN, NaN, NaN]);
  const m = { ...grid(), colEnd: revoked() };
  assert.deepEqual(shapeRows(/** @type {any} */ (m), 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
});

test('ratioOf reads each side of the box once', () => {
  const { proxy, n } = counted({ width: 100, height: 50 });
  assert.equal(ratioOf(proxy), 2);
  assert.deepEqual(once(n), []);
  assert.equal(n.height, 1);
});

test('shapeRows reads a list shared as both track lists once per key', () => {
  const { proxy, n } = counted(colEnd.slice());
  const m = { ...grid(), colStart: proxy, colEnd: proxy };
  // Columns 1 to 1 on one list: 0 px wide, so one row.
  assert.deepEqual(shapeRows(/** @type {any} */ (m), 1, [2, 1, 3, 2], 'se'), [2, 1, 3, 2]);
  assert.deepEqual(once(n), []);
  assert.equal(n.length, 1);
  assert.equal(n['0'], 1);
});

test('shapeRows reads an area that is also the start list once per key, 0 and "0" alike', () => {
  const { proxy, n } = counted([2, 1, 3, 3]);
  const { proxy: snap, n: sn } = counted({ ...grid(), colStart: proxy });
  // Column 1 starts at the area's first line, 2: 88 px wide and 98 px with the gap is 3 rows.
  assert.deepEqual(shapeRows(/** @type {any} */ (snap), 1, /** @type {any} */ (proxy), 'se'), [2, 1, 5, 3]);
  assert.deepEqual(once(n), []);
  assert.deepEqual(once(sn), []);
  assert.equal(n.length, 1);
  assert.equal(n['0'], 1);
});

test('a value of the wrong type is no value and never throws', () => {
  assert.equal(keepsShape({ shiftKey: /** @type {any} */ (1) }, 'se'), false);
  assert.equal(keepsShape({ shiftKey: true }, /** @type {any} */ (new String('se'))), false);
  assert.equal(ratioOf({ width: /** @type {any} */ (Symbol('w')), height: 50 }), 0);
  assert.equal(ratioOf({ width: 100, height: /** @type {any} */ ('50') }), 0);
  assert.deepEqual(shapeRows(grid(), /** @type {any} */ (Symbol('r')), [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), /** @type {any} */ ('1'), [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), 1, [2, 1, 3, 3], /** @type {any} */ (7)), [2, 1, 3, 3]);
  const m = { ...grid(), rg: /** @type {any} */ (Symbol('g')) };
  assert.deepEqual(shapeRows(/** @type {any} */ (m), 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ ([2, Symbol('c'), 3, 3]), 'se'), [2, NaN, 3, 3]);
});

/** An iterator of four 9s that uses no array iterator. */
function nines() {
  let i = 0;
  return { next: () => (i++ < 4 ? { value: 9, done: false } : { value: undefined, done: true }) };
}

test('built-ins replaced after load change nothing', () => {
  const S = String.prototype, R = RegExp.prototype, M = Map.prototype, A = Array.prototype;
  /** @type {[any, PropertyKey, unknown][]} */
  const swaps = [
    [Math, 'round', () => 99], [Math, 'max', () => 99], [S, 'includes', () => true], [R, 'test', () => true],
    [A, Symbol.iterator, nines], [M, 'get', () => undefined],
    [M, 'set', () => undefined], [M, 'has', () => false], [Array, 'isArray', () => false],
    [Number, 'isSafeInteger', () => false], [Number, 'isFinite', () => false],
    [Object, 'getOwnPropertyDescriptor', () => undefined], [Object, 'hasOwn', () => false],
  ];
  const run = () => [keepsShape({ shiftKey: true }, 'e'), keepsShape({ shiftKey: true }, 'nw'),
    ratioOf({ width: 100, height: 50 }), shapeRows(grid(), 1, [2, 1, 3, 3], 'se'),
    shapeRows(grid(), 1, [5, 1, 9, 3], 'ne')];
  const before = swaps.map(([obj, key]) => describe(obj, key));
  const all = swaps.reduceRight((inner, [obj, key, value]) => () => patched(obj, key, value, inner), run);
  const got = all();
  assert.deepEqual(swaps.map(([obj, key]) => describe(obj, key)), before, 'a built-in was not put back');
  assert.deepEqual(got, [false, true, 2, [2, 1, 5, 3], [6, 1, 9, 3]]);
});
