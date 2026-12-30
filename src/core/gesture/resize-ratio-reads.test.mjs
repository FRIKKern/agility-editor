// keepsShape, ratioOf and shapeRows read their input as own data: no prototype, getter or throwing proxy supplies a
// value, each (object, key) is read once per call even when objects are shared, and built-ins replaced after load
// change nothing. Grid: 12 columns of 40 px with 10 px gaps (column c from (c - 1) * 50), row pitch 30, row gap 10.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepsShape, ratioOf, shapeRows } from './resize-ratio.js';

const isArray = Array.isArray;
const colStart = Array.from({ length: 12 }, (_, i) => i * 50);
const colEnd = Array.from({ length: 12 }, (_, i) => i * 50 + 40);
const grid = () => ({ cols: [], rows: [], cg: 10, rg: 10, colStart, colEnd, rowMin: 20, pitch: 30 });

const thrower = () => new Proxy({}, {
  get() { throw new Error('get'); },
  getOwnPropertyDescriptor() { throw new Error('describe'); },
  has() { throw new Error('has'); },
});
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return r.proxy; };

test('a throwing or revoked proxy reads as no value and never throws', () => {
  assert.equal(keepsShape(/** @type {any} */ (thrower()), 'se'), false);
  assert.equal(ratioOf(/** @type {any} */ (thrower())), 0);
  assert.deepEqual(shapeRows(/** @type {any} */ (thrower()), 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ (thrower()), 'se'), [NaN, NaN, NaN, NaN]);
  assert.deepEqual(shapeRows(grid(), 1, /** @type {any} */ (revoked()), 'se'), [NaN, NaN, NaN, NaN]);
  const m = { ...grid(), colEnd: revoked() };
  assert.deepEqual(shapeRows(/** @type {any} */ (m), 1, [2, 1, 3, 3], 'se'), [2, 1, 3, 3]);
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
