// groupPlaceOps and createGroupKeyLift read keys, targets, places, boxes and fx as own data: no prototype, own
// getter or throwing proxy supplies a value, and built-ins replaced after load change nothing. A browser
// KeyboardEvent still works, as its members are getters on its class. Section as in group-lift.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack } from '../../history/stack.js';
import { createGroupKeyLift, groupPlaceOps } from './group-lift.js';

/** @type {any} */ const placeOps = groupPlaceOps;
/** @type {any} */ const keyLift = createGroupKeyLift;

const MESSAGE = 'A group key lift reads plain data only.';
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, isArray = Array.isArray;
const SavedError = Error, SavedTypeError = TypeError;
/** @returns {any} */
const fresh = () => ({
  type: 'section', id: 's1', blocks: ['first', 'second', 'spare'].map((id) => ({ type: 'text', id })),
  layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [], frames: {
    wide: { ref: true, cols: 8, places: { first: { area: [2, 2, 4, 5] }, second: { area: [5, 6, 8, 8] },
      spare: { area: [9, 1, 10, 9] } } },
    compact: { cols: 5 } } },
});
/** @returns {any} */
const derived = () => ({
  first: { area: [2, 1, 4, 3] }, second: { area: [5, 4, 8, 6] }, spare: { area: [9, 1, 10, 6] },
});
const wide = { frame: 'wide', ids: ['first', 'second'] }, compact = { ...wide, frame: 'compact' };
const key = (/** @type {string} */ k) => ({ key: k });
const right = () => placeOps(fresh(), wide, key('ArrowRight')).length;
/** A lift's Space result and its lifted selection. @param {any} fx @param {any} [target] */
const space = (fx, target = wide) => {
  const keys = keyLift({ history: createStack(), ...fx }), pressed = keys.press(fresh(), target, key(' '));
  return { handled: pressed.handled, ops: pressed.ops, steps: pressed.steps, lifted: keys.lifted() };
};

/** Runs `fn` with each [obj, key, value] set, then puts back what was there, an array's length too.
 * @param {[any, PropertyKey, unknown][]} list @param {() => any} fn @returns {any} */
function patched(list, fn) {
  if (list.length === 0) return fn();
  const obj = list[0][0], k = list[0][1], value = list[0][2];
  const was = describe(obj, k), length = isArray(obj) ? describe(obj, 'length') : undefined;
  define(obj, k, { value, writable: true, configurable: true });
  try {
    return patched(list.slice(1), fn);
  } finally {
    if (was) define(obj, k, was);
    else delete obj[k];
    if (length) define(obj, 'length', length);
  }
}
const thrower = () => /** @type {any} */ (new Proxy([], {
  get() { throw new SavedError('get'); },
  getOwnPropertyDescriptor() { throw new SavedError('describe'); },
  ownKeys() { throw new SavedError('keys'); },
  getPrototypeOf() { throw new SavedError('proto'); },
}));
const revoked = () => { const r = Proxy.revocable([], {}); r.revoke(); return /** @type {any} */ (r.proxy); };
const fresh_ = (/** @type {any} */ e) => e instanceof SavedTypeError && e.message === MESSAGE;

test('Object.prototype gives no key, ids, boxes, apply or press fields', () => {
  assert.deepEqual(patched([[Object.prototype, 'key', 'ArrowRight']], () => placeOps(fresh(), wide, {})), []);
  assert.deepEqual(patched([[Object.prototype, 'ids', ['first', 'second']]],
    () => placeOps(fresh(), { frame: 'wide' }, key('ArrowRight'))), []);
  const keys = patched([[Object.prototype, 'boxes', derived]], () => keyLift({ history: createStack() }));
  assert.deepEqual(keys.press(fresh(), compact, key('ArrowDown')).ops, []);
  const lift = patched([[Object.prototype, 'apply', () => { throw new SavedError('polluted'); }]],
    () => keyLift({ history: createStack() }));
  lift.press(fresh(), wide, key(' '));
  assert.equal(lift.press(fresh(), wide, key('ArrowDown')).ops.length, 2);
  const pressed = patched([[Object.prototype, 'ops', ['ghost']], [Object.prototype, 'steps', ['ghost']],
    [Object.prototype, 'handled', false]], () => space({}));
  assert.deepEqual(pressed, { handled: true, ops: [], steps: [], lifted: wide });
});

test('an own getter never runs; a class getter, as on a KeyboardEvent, does', () => {
  let hits = 0;
  const hit = (/** @type {unknown} */ v) => { hits += 1; return v; };
  class Press { get key() { return 'ArrowRight'; } }
  assert.equal(placeOps(fresh(), wide, new Press()).length, 2);
  assert.deepEqual(placeOps(fresh(), wide, { get key() { return hit('ArrowRight'); } }), []);
  assert.deepEqual(placeOps(fresh(), { frame: 'wide', get ids() { return hit(['first']); } },
    key('ArrowRight')), []);
  const area = { first: { get area() { return hit([2, 1, 4, 3]); } }, second: { area: [5, 4, 8, 6] } };
  assert.deepEqual(placeOps(fresh(), compact, key('ArrowDown'), () => area), []);
  assert.throws(() => keyLift({ get history() { return hit(createStack()); } })
    .press(fresh(), wide, key('ArrowDown')), fresh_);
  assert.equal(hits, 0);
});

test('a throwing or revoked proxy gives a fresh TypeError, never the trap error', () => {
  for (const run of [
    () => placeOps(fresh(), wide, thrower()),
    () => placeOps(fresh(), thrower(), key('ArrowRight')),
    () => placeOps(fresh(), revoked(), key('ArrowRight')),
    () => placeOps(fresh(), { frame: 'wide', ids: revoked() }, key('ArrowRight')),
    () => placeOps(fresh(), compact, key('ArrowDown'), () => thrower()),
    () => keyLift({ history: thrower() }).press(fresh(), wide, key('ArrowDown')),
    () => keyLift(revoked()),
  ]) assert.throws(run, (e) => fresh_(e) && describe(e, 'cause') === undefined);
});

test('ids are a dense list of strings with no key past its length', () => {
  const half = ['first', 'second'];
  define(half, '0.5', { value: 'spare', enumerable: true });
  const extra = new Proxy(['first', 'second'], { ownKeys: (t) => [...Reflect.ownKeys(t), '2'] });
  const boxed = { frame: 'wide', ids: ['first', { toString: () => 'second' }] };
  for (const target of [{ frame: 'wide', ids: half }, { frame: 'wide', ids: extra }, boxed]) {
    assert.deepEqual(placeOps(fresh(), target, key('ArrowRight')), []);
  }
  assert.equal(Array.prototype.length, 0);
});

test('built-ins replaced after load change nothing', () => {
  const nothing = function* () {};
  assert.equal(patched([[Array, 'isArray', () => false]], right), 2);
  assert.equal(patched([[Reflect, 'apply', () => { throw new SavedError('apply'); }]], right), 2);
  assert.equal(patched([[Array.prototype, Symbol.iterator, nothing]], () => space({}).handled), true);
  assert.deepEqual(patched([[globalThis, 'Set', class { constructor() { throw new SavedError('Set'); } }]],
    () => space({}).lifted), wide);
  const keys = keyLift({ history: createStack(), boxes: derived }), start = fresh();
  patched([[globalThis, 'structuredClone', () => ({ derived: {} })]], () => keys.press(start, compact, key(' ')));
  const moved = keys.press(keys.press(start, compact, key('ArrowDown')).section, compact, key('Enter'));
  assert.deepEqual(moved.section.layout.frames.compact.places.first, { area: [3, 1, 5, 3] });
});

test('boxes are copied as plain data: a cycle or a function refuses the lift, a spread target lifts', () => {
  const cycle = derived();
  cycle.first.self = cycle;
  assert.equal(space({ boxes: () => cycle }, compact).handled, false);
  assert.equal(space({ boxes: () => ({ ...derived(), spare: { area: [9, 1, 10, 6], z: () => 1 } }) }, compact)
    .handled, false);
  assert.deepEqual(space({ boxes: derived }, { ...compact, ids: [...compact.ids, 'first'] }).lifted, compact);
});

test('a key comes from a class prototype only, never a plain one; a history member is its own', () => {
  let hits = 0;
  const getter = Object.create({ get key() { hits += 1; return 'ArrowRight'; } });
  assert.deepEqual(placeOps(fresh(), wide, getter), []);
  assert.deepEqual(placeOps(fresh(), wide, Object.create({ key: 'ArrowRight' })), []);
  const history = Object.create(createStack());
  assert.throws(() => keyLift({ history }).press(fresh(), wide, key('ArrowDown')), fresh_);
  assert.equal(hits, 0);
});

test('a list with a hidden index is no list', () => {
  const ids = ['first', 'second'], s = fresh(), area = s.layout.frames.wide.places.first.area;
  define(ids, 1, { enumerable: false });
  define(area, 2, { enumerable: false });
  assert.deepEqual(placeOps(fresh(), { frame: 'wide', ids }, key('ArrowRight')), []);
  assert.deepEqual(placeOps(s, wide, key('ArrowRight')), []);
});

test('a shared object in the boxes is read once, as is an acyclic web of them', () => {
  let reads = 0, web = new Proxy({}, { ownKeys: (t) => (reads += 1, Reflect.ownKeys(t)) });
  for (let i = 0; i < 16; i += 1) web = { a: web, b: web };
  const boxes = () => ({ ...derived(), spare: { area: [9, 1, 10, 6], web } });
  assert.equal(placeOps(fresh(), compact, key('ArrowDown'), boxes).length, 2);
  assert.equal(reads, 1);
  assert.equal(space({ boxes }, compact).handled, true);
});
