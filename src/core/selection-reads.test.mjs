// Selection and group arrangement read their input as own data: no prototype, getter or throwing proxy supplies a
// value, each (object, key) is read once per call even when objects are shared, derived boxes are copied as own data
// (shared values shared, cycles kept, no depth past the limit), and built-ins replaced after load change nothing.
// Section as in selection.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupBounds, planGroupAlign, planGroupMove, selectInRect, toggleSelection } from './selection.js';
import { snapshot } from '../geometry/snapshot.js';

const describe = Object.getOwnPropertyDescriptor, isArray = Array.isArray;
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
const thrower = () => /** @type {any} */ (new Proxy([], {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
}));
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return /** @type {any} */ (r.proxy); };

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
