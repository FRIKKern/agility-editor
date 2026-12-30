// startResize and updateResize read their input as own data: no prototype, getter or throwing proxy supplies a value,
// each (object, key) is read once per call even when objects are shared, and built-ins replaced after load change
// nothing. Grid as in resize.test.mjs: 8 tracks of 100 px, 20 px gaps, rows on a 50 px pitch; b1 draws from x 240 to
// 580, y 50 to 140.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startResize, updateResize, endResize } from './resize.js';
import { snapshot } from '../../geometry/snapshot.js';

const isArray = Array.isArray;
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
