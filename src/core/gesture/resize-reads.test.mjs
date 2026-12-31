// startResize and updateResize read their input as own data: no prototype, getter or throwing proxy supplies a value,
// each (object, key) is read once per call even when objects are shared, and built-ins replaced after load change
// nothing. Grid as in resize.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch; b1 draws from x 240 to
// 580, y 50 to 140.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startResize, updateResize, endResize } from './resize.js';
import { snapshot } from '../../geometry/snapshot.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, isNaN = Number.isNaN;
const m = snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: [{ type: 'text', id: 'b1' }],
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 3, 4, 6] } } }, compact: { cols: 8 } } },
});
/** A press on the east edge, or the south-east corner. @returns {any} */
const east = () => startResize(section(), 'wide', 'b1', 'e', { x: 580, y: 140 }, m);
/** @returns {any} */
const corner = () => startResize(section(), 'wide', 'b1', 'se', { x: 580, y: 140 }, m);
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
const none = [NaN, NaN, NaN, NaN];

test('a prototype gives a pull no Alt, no Shift, no floor, no derived boxes and no column edge', () => {
  const alt = patched([[Object.prototype, 'alt', true]], () => updateResize(east(), { x: 710, y: 140 }).target);
  const shift = patched([[Object.prototype, 'shift', true]], () => updateResize(corner(), { x: 710, y: 160 }).target);
  const floor = patched([[Object.prototype, 'leastCols', 3]], () => east().leastCols);
  const kept = patched([[Object.prototype, 'derived', derived()]], east);
  const width = patched([[Array.prototype, 20, 1000]],
    () => updateResize({ ...east(), leastCols: 20 }, { x: 710, y: 140 }).ghost.width);
  let sets = 0;
  define(Object.prototype, 'target', { configurable: true, set() { sets++; } });
  try {
    updateResize(east(), { x: 710, y: 140 });
  } finally {
    delete /** @type {any} */ (Object.prototype).target;
  }
  assert.deepEqual([alt, shift, floor], [[2, 3, 4, 7], [2, 3, 4, 7], 1]);
  assert.equal(Object.hasOwn(kept, 'derived'), false);
  assert.ok(isNaN(width), `a column edge from Array.prototype drew the ghost ${width} wide`);
  assert.equal(sets, 0);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 20), false);
});

test('a getter is never run and supplies nothing, on a press and on a pull', () => {
  let runs = 0;
  const s = section();
  define(s, 'id', { enumerable: true, get() { runs++; return 's1'; } });
  const pointer = { get x() { runs++; return 580; }, y: 140 };
  const start = startResize(s, 'wide', 'b1', 'e', pointer, m, { get leastCols() { runs++; return 3; } });
  const state = east();
  define(state, 'x0', { enumerable: true, get() { runs++; return 580; } });
  const pulled = updateResize(state, { x: 710, y: 140, get alt() { runs++; return true; } });
  const grid = { ...m };
  define(grid, 'pitch', { enumerable: true, get() { runs++; return 50; } });
  const tall = updateResize({ ...east(), m: grid }, { x: 580, y: 200 });
  assert.deepEqual([start.sid, start.x0, start.leastCols], [undefined, NaN, 1]);
  assert.deepEqual([pulled.x0, pulled.target], [undefined, [2, 3, 4, 6]]);
  assert.ok(isNaN(tall.ghost.height));
  assert.equal(runs, 0);
});

test('each (object, key) is read once per call, shared objects and lists too', () => {
  const pointer = counted({ x: 580, y: 140 }), opts = counted({ leastCols: 1 });
  startResize(section(), 'wide', 'b1', 'e', pointer.proxy, m, opts.proxy);
  const state = counted(corner());
  const viaState = updateResize(state.proxy, { x: 710, y: 160, shift: true });
  const grid = counted({ ...m });
  const viaGrid = updateResize({ ...corner(), m: grid.proxy }, { x: 710, y: 160, shift: true });
  const area = counted([2, 3, 4, 6]);
  const viaArea = updateResize({ ...corner(), orig: area.proxy, target: area.proxy }, { x: 710, y: 200, alt: true });
  const plain = updateResize(corner(), { x: 710, y: 160, shift: true });
  assert.deepEqual([twice(pointer.n), twice(opts.n), twice(state.n), twice(grid.n), twice(area.n)],
    [[], [], [], [], []]);
  assert.deepEqual([viaState.target, viaGrid.target, viaArea.target], [plain.target, plain.target, [1, 2, 5, 7]]);
  assert.deepEqual(viaGrid.ghost, plain.ghost);
});

test('a list the place\'s area and the snapshot share is described once on a press', () => {
  const a = counted([2, 3, 4, 6]);
  const s = section();
  s.layout.frames.wide.places.b1.area = a.proxy;
  const start = startResize(s, 'wide', 'b1', 'e', { x: 580, y: 140 }, { ...m, colStart: a.proxy });
  assert.deepEqual(twice(a.n), []);
  assert.deepEqual([start.orig, start.ghost.x], [[2, 3, 4, 6], 4]);
});

test('a hostile proxy holds nothing and throws nothing; a press on one names no frame', () => {
  for (const bad of [thrower(), revoked()]) {
    const pulled = updateResize(bad, bad);
    const deep = updateResize({ ...east(), m: bad, orig: bad, dir: bad }, bad);
    const pressed = startResize(section(), 'wide', 'b1', 'e', bad, bad, bad);
    assert.deepEqual([pulled.target, deep.target, Object.keys(pulled)], [none, none, ['target', 'ghost']]);
    assert.deepEqual([pressed.orig, pressed.x0, pressed.leastCols, pressed.ghost.x], [[2, 3, 4, 6], NaN, 1, NaN]);
    assert.equal(endResize(bad), null);
    assert.throws(() => startResize(bad, 'wide', 'b1', 'e', bad, bad, bad),
      /^Error: wide is not a frame of this section$/);
  }
});

test('built-ins replaced after load change nothing', () => {
  const run = () => {
    const e = updateResize(east(), { x: 710, y: 140 });
    const w = updateResize(startResize(section(), 'wide', 'b1', 'w', { x: 240, y: 140 }, m), { x: 110, y: 140 });
    const shape = updateResize(corner(), { x: 710, y: 160, shift: true });
    const mirror = updateResize(corner(), { x: 710, y: 200, alt: true });
    const drop = endResize(updateResize(startResize(section(), 'compact', 'b1', 's', { x: 10, y: 140 }, m,
      { derived: derived() }), { x: 10, y: 200 }));
    return [e.target, e.ghost, w.target, w.ghost, shape.target, shape.ghost, mirror.target, mirror.ghost,
      endResize(e), endResize(east()), drop];
  };
  const want = run();
  const got = patched([[Math, 'max', () => 0], [Math, 'min', () => 0], [String.prototype, 'includes', () => true],
    [RegExp.prototype, 'test', () => true], [Array.prototype, Symbol.iterator, function* () {}],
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
  assert.deepEqual([want[0], want[4], want[6]], [[2, 3, 4, 7], [2, 3, 5, 7], [1, 2, 5, 7]]);
});
