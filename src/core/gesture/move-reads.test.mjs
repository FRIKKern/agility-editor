// startMove, updateMove, endMove and dragAxis read their input as own data: no prototype, getter or throwing proxy
// supplies a value, each (object, key) is read once per call even when objects are shared, and built-ins replaced
// after load change nothing. Grid as in move.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMove, updateMove, endMove } from './move.js';
import { dragAxis } from './drag-axis.js';
import { snapshot } from '../../geometry/snapshot.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, isNaN = Number.isNaN;
const m = snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 3, 4, 5] } } }, compact: { cols: 8 } } },
});
/** @returns {any} */
const press = () => startMove(section(), 'wide', 'b1', { x: 300, y: 80 }, m);
const derived = () => ({ b1: { area: [1, 1, 3, 9] } });

/** Runs `fn` with each [obj, key, value] set, then puts back what was there, an array's length too.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const obj = list[0][0], key = list[0][1], value = list[0][2];
  const was = describe(obj, key), length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, key, { value, writable: true, configurable: true });
  try {
    return patched(list.slice(1), fn);
  } finally {
    if (was) define(obj, key, was);
    else delete obj[key];
    if (length) define(obj, 'length', length);
  }
}

/** A proxy that counts every get and own-property read per key. @param {object} target */
function counted(target) {
  const n = Object.create(null);
  const bump = (/** @type {PropertyKey} */ k) => { n[String(k)] = (n[String(k)] || 0) + 1; };
  const proxy = new Proxy(target, {
    get: (t, k, r) => (bump(k), Reflect.get(t, k, r)),
    getOwnPropertyDescriptor: (t, k) => (bump(k), Reflect.getOwnPropertyDescriptor(t, k)),
  });
  return { proxy: /** @type {any} */ (proxy), n };
}
const twice = (/** @type {Record<string, number>} */ n) => Object.keys(n).filter((k) => n[k] > 1);

const thrower = () => /** @type {any} */ (new Proxy([], {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
}));
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return /** @type {any} */ (r.proxy); };

test('a prototype gives a move no Shift, no derived boxes, no places, no pitch and no column edge', () => {
  const axis = patched([[Object.prototype, 'shift', true]], () => updateMove(press(), { x: 540, y: 110 }).axis);
  const kept = patched([[Object.prototype, 'derived', derived()]], press);
  const noPitch = { ...m, pitch: undefined };
  delete noPitch.pitch;
  const y = patched([[Object.prototype, 'pitch', 50]],
    () => startMove(section(), 'wide', 'b1', { x: 300, y: 80 }, noPitch).ghost.y);
  const short = { ...m, colStart: m.colStart.slice(0, 2) };
  const x = patched([[Array.prototype, 2, 240]],
    () => startMove(section(), 'wide', 'b1', { x: 300, y: 80 }, short).ghost.x);
  patched([[Object.prototype, 'places', derived()]], () => assert.throws(
    () => startMove(section(), 'compact', 'b1', { x: 10, y: 10 }, m), /b1 has no place in compact: pass its derived/));
  assert.equal(axis, null);
  assert.equal(Object.hasOwn(kept, 'derived'), false);
  assert.ok(isNaN(y), `a pitch from the prototype drew the ghost at ${y}`);
  assert.ok(isNaN(x), `a column edge from Array.prototype drew the ghost at x ${x}`);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 2), false);
});

test('a hidden compact frame is no frame: the implied one takes the derived boxes, as frameAt does', () => {
  const s = section();
  delete s.layout.frames.compact;
  define(s.layout.frames, 'compact', { value: {} });
  assert.deepEqual(startMove(s, 'compact', 'b1', { x: 10, y: 10 }, m, { derived: derived() }).orig, [1, 1, 3, 9]);
});

test('a getter is never run and supplies nothing, in the drop\'s derived boxes too', () => {
  let runs = 0;
  const s = section();
  define(s, 'id', { enumerable: true, get() { runs++; return 's1'; } });
  const grid = { ...m };
  define(grid, 'pitch', { enumerable: true, get() { runs++; return 50; } });
  const start = startMove(s, 'wide', 'b1', { get x() { runs++; return 300; }, y: 80 }, grid);
  const state = press();
  define(state, 'x0', { enumerable: true, get() { runs++; return 300; } });
  const moved = updateMove(state, { x: 540, y: 80, get shift() { runs++; return true; } });
  const boxes = { b1: { area: [1, 1, 3, 9], get z() { runs++; return 9; } } };
  const op = /** @type {any} */ (endMove(updateMove(startMove(section(), 'compact', 'b1', { x: 10, y: 10 }, m,
    { derived: boxes }), { x: 10, y: 110 })));
  assert.deepEqual([start.sid, start.x0, start.ghost.y], [undefined, NaN, NaN]);
  assert.deepEqual([moved.axis, moved.x0], [null, undefined]);
  assert.deepEqual(op.derived, derived());
  assert.equal(runs, 0);
});

test('each (object, key) is read once per call, shared objects and lists too', () => {
  const pointer = counted({ x: 300, y: 80 });
  startMove(section(), 'wide', 'b1', pointer.proxy, m);
  const state = counted(press());
  const viaState = updateMove(state.proxy, { x: 540, y: 80 });
  const grid = counted({ ...m });
  const viaGrid = updateMove({ ...press(), m: grid.proxy }, { x: 540, y: 80 });
  const shared = counted({ x: 360, y: 110 });
  const viaShared = updateMove({ ...press(), grab: shared.proxy }, shared.proxy);
  const area = counted([2, 3, 4, 5]);
  const still = endMove({ ...press(), orig: area.proxy, target: area.proxy });
  const plain = updateMove(press(), { x: 540, y: 80 });
  assert.deepEqual([twice(pointer.n), twice(state.n), twice(grid.n), twice(shared.n), twice(area.n)],
    [[], [], [], [], []]);
  const sharedPlain = updateMove({ ...press(), grab: { x: 360, y: 110 } }, { x: 360, y: 110 });
  assert.deepEqual([viaState.target, viaGrid.target, viaShared.target, still],
    [plain.target, plain.target, sharedPlain.target, null]);
});

test('a hostile proxy holds nothing and throws nothing; a press on one names no frame', () => {
  for (const bad of [thrower(), revoked()]) {
    const moved = updateMove(bad, bad);
    const deep = updateMove({ ...press(), m: bad, orig: bad, grab: bad }, { x: 540, y: 80 });
    assert.deepEqual([moved.axis, moved.target], [null, [NaN, NaN, NaN, NaN]]);
    assert.deepEqual(deep.target, [NaN, NaN, NaN, NaN]);
    assert.equal(endMove(bad), null);
    assert.equal(endMove({ ...press(), target: bad }), null);
    assert.throws(() => startMove(bad, 'wide', 'b1', bad, bad), /^Error: wide is not a frame of this section$/);
  }
});

test('built-ins replaced after load change nothing', () => {
  const run = () => {
    const s = updateMove(press(), { x: 540, y: 110, shift: true });
    const drop = endMove(updateMove(startMove(section(), 'compact', 'b1', { x: 10, y: 10 }, m,
      { derived: derived() }), { x: 10, y: 110 }));
    /** @type {unknown} */ let refused;
    try {
      startMove(section(), 'nope', 'b1', { x: 0, y: 0 }, m);
    } catch (e) {
      refused = e instanceof SavedError && e.message;
    }
    return [s.target, s.axis, s.ghost, endMove(s), endMove(press()), drop, refused];
  };
  const want = run();
  const got = patched([[Math, 'max', () => 0], [Math, 'abs', () => 0], [Array.prototype, 'every', () => true],
    [Array.prototype, Symbol.iterator, function* () {}], [globalThis, 'structuredClone', () => ({})],
    [globalThis, 'Map', class {}], [globalThis, 'Error', class {}], [Number, 'isSafeInteger', () => false],
    [Array, 'isArray', () => false], [Reflect, 'ownKeys', () => []], [Reflect, 'apply', () => undefined],
    [Object, 'hasOwn', () => false], [Object, 'getOwnPropertyDescriptor', () => undefined],
    [Object, 'defineProperty', () => ({})]], () => {
    try {
      return run();
    } catch (e) {
      return e;
    }
  });
  assert.deepEqual(got, want);
  assert.deepEqual(want.slice(0, 2), [[2, 5, 4, 7], 'rows']);
});

test('dragAxis runs no valueOf, never throws on a symbol, and keeps Math.abs from load', () => {
  let runs = 0;
  const ten = /** @type {any} */ ({ valueOf() { runs++; return 10; } });
  assert.equal(dragAxis(ten, 0, true), null);
  assert.equal(dragAxis(/** @type {any} */ (Symbol('dx')), 1, true), null);
  assert.equal(patched([[Math, 'abs', (/** @type {number} */ v) => -v]], () => dragAxis(10, 3, true)), 'rows');
  assert.equal(dragAxis(10, 3, true), 'rows');
  assert.equal(runs, 0);
});
