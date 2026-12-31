// Rects, areas, bounds and options are read as own data: no prototype, getter, hole or trap decides a plan or a guide.
import assert from 'node:assert/strict';
import test from 'node:test';
import { findSnapGuides, planEqualGapDistribution, planTidyPack } from './distribute.js';

/** Send runtime input through the boundary even when it fails the declared types. @param {unknown} rects
 * @param {unknown} [bounds] */
const pack = (rects, bounds = [1, 1, 21, 21]) => planTidyPack(/** @type {any} */ (rects), /** @type {any} */ (bounds));
/** @param {unknown} rects */
const spread = (rects) => planEqualGapDistribution(/** @type {any} */ (rects), 'cols', [1, 1, 21, 21]);
/** @param {unknown} moving @param {unknown} siblings @param {unknown} [opts] */
const guides = (moving, siblings, opts) =>
  findSnapGuides(/** @type {any} */ (moving), /** @type {any} */ (siblings), /** @type {any} */ (opts));

const a = () => ({ id: 'a', area: [1, 1, 3, 3] });
const b = () => ({ id: 'b', area: [1, 6, 3, 8] });
const c = () => ({ id: 'c', area: [1, 15, 3, 17] });
const moving = () => ({ id: 'm', area: [1, 3.25, 3, 5.25] });
const PACKED = { ok: true, gap: 0, places: { a: { area: [1, 1, 3, 3] }, b: { area: [1, 3, 3, 5] } } };
const SPREAD = {
  ok: true, gap: 5, places: { a: { area: [1, 1, 3, 3] }, b: { area: [1, 8, 3, 10] }, c: { area: [1, 15, 3, 17] } },
};
const INVALID = { ok: false, reason: 'invalid-rects' };
const NONE = { guides: [], delta: { x: 0, y: 0 } };
const row = (/** @type {string} */ edge, /** @type {number} */ at) =>
  ({ axis: 'rows', at, from: 1, to: 5.25, delta: 0, movingEdge: edge, siblingEdge: edge, siblingId: 'a' });
const SNAP = {
  guides: [
    { axis: 'cols', at: 3, from: 1, to: 3, delta: -0.25, movingEdge: 'left', siblingEdge: 'right', siblingId: 'a' },
    row('top', 1), row('cy', 2), row('bottom', 3),
  ],
  delta: { x: -0.25, y: 0 },
};

/** Runs `run` with `key` set on `proto` and returns what it gave; the key is taken off again whatever happens, before
 * any assertion runs. Array.prototype is a list, so an index planted on it grows its length: that is put back too.
 * @template T @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => T} run
 * @returns {T} */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    return run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target @param {unknown} [value] */
const throwing = (target, value = new Error('trap')) => new Proxy(target, {
  get() { throw value; }, ownKeys() { throw value; }, getOwnPropertyDescriptor() { throw value; },
  getPrototypeOf() { throw value; }, has() { throw value; },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('an inherited id, area or tolerance is not there', () => {
  const ids = polluted(Object.prototype, 'id', 'ghost',
    () => [pack([{ area: [1, 1, 3, 3] }]), guides({ area: [1, 2, 3, 4] }, [a()])]);
  assert.deepEqual(ids, [INVALID, NONE], 'a rect needs its own id');
  const areas = polluted(Object.prototype, 'area', [1, 1, 3, 3],
    () => [pack([{ id: 'a' }]), guides(moving(), [a(), { id: 'x' }])]);
  assert.deepEqual(areas, [INVALID, SNAP], 'a rect needs its own area');
  const wide = polluted(Object.prototype, 'tolerance', 100, () => guides(moving(), [a()], {}));
  assert.deepEqual(wide, SNAP, 'Object.prototype.tolerance widens no snap');
});

test('a hole is no rect and no line, whatever Array.prototype holds', () => {
  const rects = polluted(Array.prototype, 1, b(), () => pack([a(), , c()]));
  assert.deepEqual(rects, INVALID, 'a hole in a rect list is not a rect from Array.prototype');
  const siblings = polluted(Array.prototype, 0, { id: 'z', area: [5, 3, 7, 5] }, () => guides(moving(), [, a()]));
  assert.deepEqual(siblings, SNAP, 'a hole in a sibling list is skipped, not filled');
  const lines = polluted(Array.prototype, 2, 3,
    () => [pack([{ id: 'a', area: [1, 1, , 3] }]), pack([a()], [1, 1, , 21])]);
  assert.deepEqual(lines, [INVALID, { ok: false, reason: 'invalid-bounds' }], 'a hole is no line');
});

test('a getter is never run: a rect, id, line or tolerance behind one is not there', () => {
  let runs = 0;
  const id = { get id() { runs += 1; return 'a'; }, area: [1, 1, 3, 3] };
  const area = [1, 1, 3, 3];
  Object.defineProperty(area, 0, { get() { runs += 1; return 1; }, enumerable: true });
  const list = [a()];
  Object.defineProperty(list, 1, { get() { runs += 1; return b(); }, enumerable: true });
  assert.deepEqual(pack([id]), INVALID);
  assert.deepEqual(pack([{ id: 'a', area }]), INVALID);
  assert.deepEqual(pack(list), INVALID);
  assert.deepEqual(guides(moving(), list), SNAP);
  assert.deepEqual(guides(moving(), [a()], { get tolerance() { runs += 1; return 100; } }), SNAP);
  assert.equal(runs, 0);
});

test('a hostile proxy reads as no data instead of throwing', () => {
  const hostile = [throwing([a()]), revoked(), throwing({ id: 'a', area: [1, 1, 3, 3] }), throwing([], undefined)];
  for (let i = 0; i < hostile.length; i += 1) {
    const bad = hostile[i];
    assert.deepEqual(pack(bad), INVALID);
    assert.deepEqual(pack([a()], bad), { ok: false, reason: 'invalid-bounds' });
    assert.deepEqual(spread([bad, a()]), INVALID);
    assert.deepEqual(guides(bad, [a()]), NONE);
    assert.deepEqual(guides(moving(), bad), NONE);
    assert.deepEqual(guides(moving(), [bad, a()], bad), SNAP, 'a bad sibling is skipped, bad options are none');
  }
});

test('fields are read as own data, never through a get trap, so a proxy cannot pass a check and then change', () => {
  let gets = 0;
  /** @param {object} target @param {string} key @param {unknown} later */
  const flipping = (target, key, later) => new Proxy(target, {
    get: (t, k, r) => (k === key && gets++ > 0 ? later : Reflect.get(t, k, r)),
  });
  assert.deepEqual(pack([flipping(a(), 'area', [1, 1, 99, 99]), b()]), PACKED, 'the area checked is the area placed');
  assert.deepEqual(pack([flipping(a(), 'id', 'b'), b()]), PACKED, 'the id checked is the id placed');
  assert.deepEqual(guides(flipping(moving(), 'area', [1, 50, 3, 52]), [a()]), SNAP);
  const counted = new Proxy([b(), a()], { get: (t, k, r) => { gets += 1; return Reflect.get(t, k, r); } });
  assert.deepEqual(pack(counted), PACKED);
  assert.equal(gets, 0);
});

test('replaced Array.prototype, Set.prototype and Object members change no plan or guide', () => {
  const all = () => [pack([b(), a()]), spread([c(), a(), b()]), guides(moving(), [a()])];
  const want = [PACKED, SPREAD, SNAP];
  assert.deepEqual(polluted(Array.prototype, Symbol.iterator, function* () {}, all), want, 'iterator');
  assert.deepEqual(polluted(Array.prototype, 'push', () => 0, all), want, 'push');
  assert.deepEqual(polluted(Array.prototype, 'sort', function () { return this; }, all), want, 'sort');
  assert.deepEqual(polluted(Array.prototype, 'map', () => [], all), want, 'map');
  assert.deepEqual(polluted(Array.prototype, 'filter', () => [], all), want, 'filter');
  assert.deepEqual(polluted(Set.prototype, 'has', () => true, all), want, 'no id is taken for a duplicate');
  assert.deepEqual(polluted(Object, 'fromEntries', () => ({}), all), want, 'fromEntries');
  assert.deepEqual(polluted(Object.prototype, 'get', () => 9, all), want, 'Object.prototype.get makes no accessor');
});
