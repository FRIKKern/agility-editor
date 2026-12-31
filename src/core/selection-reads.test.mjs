// Selection and group arrangement read their input as own data: no prototype, getter or throwing proxy supplies a
// value, each (object, key) is read once per call even when objects are shared, derived boxes are copied as own data
// (shared values shared, cycles kept, no depth past the limit), and built-ins replaced after load change nothing.
// Section as in selection.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupBounds, planGroupAlign, planGroupMove, selectInRect, toggleSelection } from './selection.js';
import { snapshot } from '../geometry/snapshot.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error;
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: ['b2', 'b3', 'b1', 'b4'].map((id) => ({ type: 'text', id })),
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 2, 4, 5], z: 3 }, b2: { area: [5, 6, 8, 8] },
      b4: { area: [9, 1, 10, 2] } } }, compact: { cols: 5 } } },
});
/** @returns {any} */
const derived = () => ({ b1: { area: [2, 1, 4, 3], z: 3 }, b2: { area: [5, 4, 8, 6] }, b3: { area: [8, 1, 9, 6] },
  b4: { area: [9, 1, 10, 6] } });
const grid = snapshot({ left: 100, cols: [20, 40, 50, 70, 30, 60, 45, 35], rows: Array(10).fill(15), columnGap: 10,
  rowGap: 5 });
const ids = ['b1', 'b2'];
const op = (id, area, frame = 'wide') => ({ op: 'place', section: 's1', frame, id, area });
const moved = [op('b2', [6, 6, 9, 8]), op('b1', [3, 2, 5, 5])];

/** Runs `fn` with each [obj, key, value] set, then puts back what was there, an array's length too.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const obj = list[0][0], key = list[0][1], value = list[0][2];
  const was = describe(obj, key), length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, configurable: true }));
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

test('a prototype gives no places, no derived boxes, no area, no id and no list item', () => {
  const places = { b1: { area: [2, 2, 4, 5] }, b2: { area: [5, 6, 8, 8] } };
  const viaPlaces = patched([[Object.prototype, 'places', places]], () =>
    [groupBounds(section(), 'compact', ids), selectInRect(section(), 'compact', [1, 1, 20, 20])]);
  const viaDerived = patched([[Object.prototype, 'derived', derived()]], () => groupBounds(section(), 'compact', ids));
  const s = section();
  delete s.layout.frames.wide.places.b1.area;
  const viaArea = patched([[Object.prototype, 'area', [1, 1, 2, 2]]], () => groupBounds(s, 'wide', ids));
  const hole = patched([[Array.prototype, 0, 'b1']], () => toggleSelection(section(), [, 'b2'], 'b4'));
  let sets = 0;
  define(Object.prototype, 'derived', { configurable: true, set() { sets++; } });
  try {
    const ops = planGroupMove(section(), 'compact', ids, [2, 20], { derived: derived() });
    assert.deepEqual(describe(ops[0], 'derived')?.value, derived());
  } finally {
    delete /** @type {any} */ (Object.prototype).derived;
  }
  const getless = patched([[Object.prototype, 'get', () => 1], [Object.prototype, 'set', () => {}]],
    () => planGroupMove(section(), 'wide', ids, [1, 0]));
  assert.deepEqual([viaPlaces, viaDerived, viaArea, hole, sets], [[null, []], null, null, ['b2', 'b4'], 0]);
  assert.deepEqual(getless, moved);
  assert.equal(Object.hasOwn(Array.prototype, 0), false);
});

test('a getter is never run and supplies nothing', () => {
  let runs = 0;
  const s = section();
  define(s.layout.frames.wide, 'places', { enumerable: true, get() { runs++; return derived(); } });
  const area = [2, 2, 4, 5];
  define(area, 0, { enumerable: true, get() { runs++; return 2; } });
  const t = section();
  t.layout.frames.wide.places.b1.area = area;
  const opts = { get derived() { runs++; return derived(); } };
  const rect = { x: 100, y: 0, width: 400, get height() { runs++; return 200; } };
  const got = [groupBounds(s, 'wide', ids), groupBounds(t, 'wide', ['b1']),
    groupBounds(section(), 'compact', ids, opts), selectInRect(section(), 'wide', rect, { snapshot: grid }),
    planGroupMove(section(), 'wide', ids, /** @type {any} */ ({ 0: 1, 1: 0 }))];
  assert.deepEqual(got, [null, [NaN, 2, 4, 5], null, [], []]);
  assert.equal(runs, 0);
});

test('each (object, key) is read once per call, shared places, areas, lists and snapshots too', () => {
  const area = counted([2, 2, 4, 5]), place = counted({ area: area.proxy });
  const s = section();
  s.layout.frames.wide.places = { b1: place.proxy, b2: place.proxy };
  const bounds = groupBounds(s, 'wide', ids), counts = [twice(area.n), twice(place.n)];
  const list = counted(['b1', 'b2']);
  const ops = planGroupMove(section(), 'wide', list.proxy, [1, 0]);
  const m = counted({ ...grid, colStart: counted([...grid.colStart]).proxy });
  const picked = selectInRect(section(), 'wide', { x: 380, y: 100, width: -100, height: -60 }, { snapshot: m.proxy });
  const box = counted(derived().b1), d = derived();
  d.b1 = box.proxy;
  d.b3 = box.proxy;
  const from = counted(d);
  const pinned = planGroupMove(section(), 'compact', ids, [2, 20], { derived: from.proxy });
  assert.deepEqual([...counts, twice(list.n), twice(m.n), twice(box.n), twice(from.n)], [[], [], [], [], [], []]);
  assert.deepEqual([bounds, ops, picked], [[2, 2, 4, 5], moved, ['b2', 'b1']]);
  assert.deepEqual(pinned[0].derived, { ...derived(), b3: derived().b1 });
  assert.equal(pinned[0].derived.b1, pinned[0].derived.b3);
});

test('a hostile proxy holds nothing and throws nothing', () => {
  for (const bad of [thrower(), revoked()]) {
    const s = section();
    s.layout.frames.wide.places.b1 = bad;
    const got = [toggleSelection(bad, bad, 'b1'), selectInRect(bad, 'wide', bad, bad),
      selectInRect(section(), 'wide', bad, { snapshot: bad }), groupBounds(bad, 'wide', bad, bad),
      groupBounds(s, 'wide', ids), planGroupMove(section(), 'wide', ids, bad), planGroupAlign(bad, bad, bad, 'left'),
      planGroupMove(section(), 'compact', ids, [1, 0], { derived: { ...derived(), b9: bad } })];
    assert.deepEqual(got, [[], [], [], null, null, [], [], []]);
  }
  const endless = /** @type {any} */ (new Proxy([1, 0], { get: (t, k) => k === 'length' ? Infinity : Reflect.get(t, k),
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? { value: Infinity, writable: true } : describe(t, k) }));
  assert.deepEqual(planGroupMove(section(), 'wide', ids, endless), []);
});

test('derived boxes keep their cycles and refuse nesting past the limit or a function', () => {
  const d = derived();
  d.b3.self = d.b3;
  const first = /** @type {any} */ (planGroupMove(section(), 'compact', ids, [2, 20], { derived: d })[0]);
  assert.equal(first.derived.b3.self, first.derived.b3);
  assert.notEqual(first.derived.b3, d.b3);
  /** @type {any} */ let deep = {};
  for (let i = 0; i < 5000; i++) deep = { deep };
  const nested = { ...derived(), b3: { area: [8, 1, 9, 6], deep } };
  assert.deepEqual(planGroupMove(section(), 'compact', ids, [2, 20], { derived: nested }), []);
  const fn = { ...derived(), b3: { area: [8, 1, 9, 6], f() {} } };
  assert.deepEqual(planGroupAlign(section(), 'compact', ids, 'right', { derived: fn }), []);
});

test('built-ins replaced after load change nothing', () => {
  const run = () => [toggleSelection(section(), ['b1'], 'b2'), selectInRect(section(), 'wide', [3, 4, 7, 7]),
    selectInRect(section(), 'wide', { x: 380, y: 100, width: -100, height: -60 }, { snapshot: grid }),
    groupBounds(section(), 'wide', ids), planGroupMove(section(), 'wide', ids, [1, 0]),
    planGroupAlign(section(), 'compact', ids, 'right', { derived: derived() })];
  const want = run();
  const got = patched([[Math, 'max', () => 0], [Math, 'min', () => 0], [globalThis, 'Map', class {}],
    [Array.prototype, Symbol.iterator, function* () {}], [globalThis, 'Set', class {}],
    [Set.prototype, 'has', () => true], [Map.prototype, 'get', () => undefined], [Number, 'isInteger', () => false],
    [Array, 'isArray', () => false],
    [Reflect, 'ownKeys', () => []], [Reflect, 'apply', () => undefined], [Object, 'hasOwn', () => false],
    [Object, 'getOwnPropertyDescriptor', () => undefined], [Object, 'defineProperty', () => ({})],
    [Object, 'assign', () => ({})], [Object, 'create', () => ({})]], () => {
    try {
      return run();
    } catch (e) {
      return e;
    }
  });
  assert.deepEqual(got, want);
  assert.deepEqual(want.slice(0, 5), [['b2', 'b1'], ['b2', 'b1'], ['b2', 'b1'], [2, 2, 8, 8], moved]);
});
