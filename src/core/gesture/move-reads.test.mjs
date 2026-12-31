// startMove, updateMove, endMove and dragAxis read their input as own data: no prototype, getter or throwing proxy
// supplies a value, each (object, key) is read once per call even when objects are shared, and built-ins replaced
// after load change nothing. Grid as in move.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMove, updateMove, endMove } from './move.js';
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
