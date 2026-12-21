// startGroupMove, updateGroupMove and dropGroupOps read their input as own data: no prototype, getter, hole, key past
// a list's length, cycle or throwing proxy supplies a value or escapes, and built-ins replaced after load change
// nothing. Grid as in group-move.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { snapshot } from '../../geometry/snapshot.js';
import { dropGroupOps, startGroupMove, updateGroupMove } from './group-move.js';

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, ownKeys = Reflect.ownKeys;
/** @returns {any} */
const section = () => ({
  type: 'section', id: 's1', blocks: ['b2', 'b3', 'b1'].map((id) => ({ type: 'text', id })),
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
    frames: { wide: { cols: 8, ref: true, places: { b1: { area: [2, 2, 4, 4] }, b2: { area: [3, 3, 6, 6] } } } } },
});
const ids = ['b1', 'b2'], point = { x: 150, y: 70 };
/** @returns {any} */
const grid = () => snapshot({ left: 0, cols: Array(8).fill(100), rows: Array(6).fill(40), columnGap: 20, rowGap: 10 });
/** @returns {any} */
const press = () => startGroupMove(section(), 'wide', ids, point, grid());
/** @returns {any} */
const derived = () => ({ b1: { area: [2, 2, 4, 4] }, b2: { area: [3, 3, 6, 6] }, b3: { area: [7, 1, 8, 6] } });
/** @returns {any} */
const compact = () => startGroupMove(section(), 'compact', ids, point, grid(), { derived: derived() });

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

/** @param {object} target @returns {any} */
const thrower = (target) => new Proxy(target, {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
});
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return /** @type {any} */ (r.proxy); };

test('a prototype gives a group move no Shift, no derived boxes and no member', () => {
  const axis = patched([[Object.prototype, 'shift', true]], () => updateGroupMove(press(), { x: 390, y: 150 }).axis);
  const ops = patched([[Object.prototype, 'derived', derived()]],
    () => dropGroupOps(updateGroupMove(press(), { x: 150, y: 170 })));
  const inherited = patched([[Object.prototype, 'derived', derived()]],
    () => startGroupMove(section(), 'compact', ids, point, grid()));
  const sparse = ['b1'];
  sparse.length = 2;
  const holed = patched([[Array.prototype, 1, 'b2']], () => startGroupMove(section(), 'wide', sparse, point, grid()));
  assert.equal(axis, null);
  assert.equal(ops.length, 2);
  assert.equal(Object.hasOwn(ops[0], 'derived'), false);
  assert.equal(inherited, null);
  assert.equal(holed, null);
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, 1), false);
});

test('an inherited setter never takes the derived boxes a drop carries', () => {
  let hits = 0, ops;
  const was = describe(Object.prototype, 'derived');
  define(Object.prototype, 'derived', { set() { hits += 1; }, configurable: true });
  try {
    ops = dropGroupOps(updateGroupMove(compact(), { x: 150, y: 170 }));
  } finally {
    if (was) define(Object.prototype, 'derived', was);
    else delete (/** @type {any} */ (Object.prototype)).derived;
  }
  assert.equal(hits, 0);
  assert.deepEqual(ops[0].derived, derived());
});

test('a getter or a frame name with toString never runs, and refuses the press', () => {
  let runs = 0;
  const getter = (/** @type {unknown} */ value) => ({ get() { runs += 1; return value; }, enumerable: true });
  const s = section();
  define(s.layout.frames.wide.places, 'b1', getter({ area: [2, 2, 4, 4] }));
  const name = /** @type {any} */ ({ toString() { runs += 1; return 'wide'; } });
  const pointer = define(/** @type {any} */ ({ y: 70 }), 'x', getter(150));
  assert.equal(startGroupMove(section(), 'wide', ids, pointer, grid()), null);
  assert.equal(startGroupMove(section(), 'wide', ids, point, define(grid(), 'pitch', getter(50))), null);
  assert.equal(startGroupMove(s, 'wide', ids, point, grid()), null);
  assert.equal(startGroupMove(section(), name, ids, point, grid()), null);
  const start = press();
  assert.equal(updateGroupMove(start, define(/** @type {any} */ ({ y: 170 }), 'x', getter(150))), start);
  assert.equal(runs, 0);
});

test('a throwing or revoked proxy is refused, and what its trap threw never escapes', () => {
  assert.equal(startGroupMove(section(), 'wide', thrower(['b1', 'b2']), point, grid()), null);
  assert.equal(startGroupMove(section(), 'wide', ids, point, revoked()), null);
  assert.equal(startGroupMove(section(), 'wide', ids, thrower({ x: 150, y: 70 }), grid()), null);
  assert.equal(startGroupMove(thrower(section()), 'wide', ids, point, grid()), null);
  const start = press();
  assert.equal(updateGroupMove(start, thrower({})), start);
  assert.equal(updateGroupMove(start, revoked()), start);
});

test('a key past the length, a length the keys do not fill, or a cycle refuses the press', () => {
  const extra = new Proxy(['b1', 'b2'], {
    ownKeys: (t) => [...ownKeys(t), '2'],
    getOwnPropertyDescriptor: (t, k) =>
      k === '2' ? { value: 'b3', writable: true, enumerable: true, configurable: true } : describe(t, k),
  });
  const long = new Proxy(['b1', 'b2'], {
    getOwnPropertyDescriptor: (t, k) => k === 'length' ? { value: 3, writable: true, enumerable: false,
      configurable: false } : describe(t, k),
  });
  const cyclic = grid(), decimal = /** @type {any} */ (['b1']);
  cyclic.self = cyclic;
  decimal.length = 2;
  decimal['0.5'] = 'b2';
  assert.equal(startGroupMove(section(), 'wide', extra, point, grid()), null);
  assert.equal(startGroupMove(section(), 'wide', long, point, grid()), null);
  assert.equal(startGroupMove(section(), 'wide', ids, point, cyclic), null);
  assert.equal(startGroupMove(section(), 'wide', decimal, point, grid()), null);
});

test('an Array.prototype setter never sees a finding, and a broken place is still refused', () => {
  const s = section(), g = grid(), was = describe(Array.prototype, 0), length = describe(Array.prototype, 'length');
  s.layout.frames.wide.places.b1.z = 'invalid';
  assert.equal(startGroupMove(s, 'wide', ids, point, g), null, 'with no setter planted, the broken place is refused');
  let hits = 0, got;
  define(Array.prototype, 0, { set() { hits += 1; }, configurable: true });
  try {
    got = startGroupMove(s, 'wide', ids, point, g);
  } finally {
    if (was) define(Array.prototype, 0, was);
    else delete (/** @type {any} */ (Array.prototype))[0];
    if (length) define(Array.prototype, 'length', length);
  }
  assert.equal(hits, 0, 'findings are own data, so a setter on Array.prototype never runs');
  assert.equal(got, null);
  assert.equal(Array.prototype.length, 0);
  assert.notEqual(startGroupMove(section(), 'wide', ids, point, g), null);
});

test('built-ins replaced after load change no box, freeze or drop', () => {
  const s = section(), g = grid(), d = derived();
  const got = patched([[Math, 'min', () => 0], [Math, 'max', () => 0], [globalThis, 'structuredClone', () => ({})],
    [Object, 'freeze', (/** @type {unknown} */ v) => v], [String.prototype, 'startsWith', () => true]], () => {
    const start = startGroupMove(s, 'compact', ids, point, g, { derived: d });
    const next = updateGroupMove(start, { x: 150, y: 170 });
    return { start, next, ops: dropGroupOps(next) };
  });
  assert.deepEqual(got.start.orig, [2, 2, 6, 6]);
  assert.deepEqual(got.start.ghost, { x: 120, y: 50, width: 460, height: 190 });
  assert.deepEqual(got.next.target, [4, 2, 8, 6]);
  assert.ok(Object.isFrozen(got.start) && Object.isFrozen(got.next.members[0].target));
  assert.deepEqual(got.ops, [
    { op: 'place', section: 's1', frame: 'compact', id: 'b2', area: [5, 3, 8, 6], derived: derived() },
    { op: 'place', section: 's1', frame: 'compact', id: 'b1', area: [4, 2, 6, 4] },
  ]);
});

test('a spread copy of a state moves and drops; a getter, a proxy or a broken shape is a fresh TypeError', () => {
  const start = press(), next = /** @type {any} */ (updateGroupMove({ ...start, copy: true }, { x: 150, y: 170 }));
  assert.deepEqual([next.target, next.copy], [[4, 2, 8, 6], true]);
  assert.deepEqual(dropGroupOps({ ...next, copy: false }), dropGroupOps(next));
  assert.deepEqual(dropGroupOps(structuredClone(next)), dropGroupOps(next));
  const wrong = { name: 'TypeError', message: 'not a group move state' };
  const getter = define({ ...start }, 'orig', { get: () => [2, 2, 6, 6], enumerable: true });
  const broken = [{ ...start, orig: [2, 2] }, { ...start, members: 1 }];
  for (const state of [getter, thrower({ ...start }), revoked(), ...broken]) {
    assert.throws(() => updateGroupMove(state, point), wrong);
    assert.throws(() => dropGroupOps(state), wrong);
  }
});
