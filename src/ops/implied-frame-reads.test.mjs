import assert from 'node:assert/strict';
import test from 'node:test';
import { storeImplied as store, takeOutImplied as takeOut } from './implied-frame.js';
import { applyOp } from './place.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} s @param {unknown} n */
const storeImplied = (s, n) => store(/** @type {any} */ (s), n);
/** @param {unknown} s @param {unknown} op */
const takeOutImplied = (s, op) => takeOut(/** @type {any} */ (s), /** @type {any} */ (op));

const wide = () => ({ ref: true, cols: 24 });
/** A wide-only section, or one that also stores `compact`. @param {unknown} [compact] */
const section = (compact) => ({
  layout: { frames: compact === undefined ? { wide: wide() } : { wide: wide(), compact } },
});
const pin = { by: 'edit', reason: 'moved' };

/** Runs `run` with `key` set on `proto` (as data, or as the descriptor `entry`), and takes it off again whatever
 * happens. An index planted on Array.prototype grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run
 * @param {PropertyDescriptor} [entry] */
function polluted(proto, key, value, run, entry) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data(entry ?? { value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
    assert.equal(Array.prototype.length, 0);
  }
}

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, set() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, defineProperty() { throw new Error('trap'); },
  deleteProperty() { throw new Error('trap'); }, has() { throw new Error('trap'); },
});

test('an op says implied: true and names its frame as its own data, never through Object.prototype', () => {
  polluted(Object.prototype, 'implied', true, () => {
    const s = section({ cols: 8, pin, places: {} });
    assert.equal(takeOutImplied(s, { frame: 'compact' }), null);
    assert.ok(Object.hasOwn(s.layout.frames, 'compact'), 'an op that does not say implied takes nothing out');
  });
  polluted(Object.prototype, 'frame', 'compact', () => {
    assert.equal(takeOutImplied(section({ cols: 8 }), { implied: true }), null, 'an op with no frame names none');
  });
});

test('an implied frame is still taken out, with its pin and places', () => {
  const s = section({ cols: 8, pin, places: { a: { col: 1 } } });
  assert.deepEqual(takeOutImplied(s, { frame: 'compact', implied: true }),
    { op: 'pin-frame', frame: 'compact', pin, places: { a: { col: 1 } } });
  assert.ok(!Object.hasOwn(s.layout.frames, 'compact'));
  assert.equal(takeOutImplied(section({ cols: 8, extra: 1 }), { frame: 'compact', implied: true }), null);
  assert.equal(takeOutImplied(section({ cols: 12 }), { frame: 'compact', implied: true }), null);
});

test('storing the implied frame defines it as own data, whatever Object.prototype holds', () => {
  let set = 0;
  const setter = { set() { set += 1; }, get() { return undefined; }, configurable: true, enumerable: false };
  polluted(Object.prototype, 'compact', undefined, () => {
    const s = section();
    assert.equal(storeImplied(s, 'compact'), true);
    assert.equal(set, 0, 'a planted setter never runs');
    assert.deepEqual(Object.getOwnPropertyDescriptor(s.layout.frames, 'compact')?.value, { cols: 8 });
  }, setter);
  polluted(Object.prototype, 'compact', { cols: 3 }, () => {
    const s = section();
    assert.equal(storeImplied(s, 'compact'), true, 'a read-only inherited compact does not block the store');
    assert.deepEqual(Object.getOwnPropertyDescriptor(s.layout.frames, 'compact')?.value, { cols: 8 });
  }, { value: { cols: 3 }, writable: false, configurable: true, enumerable: false });
});

test('the inverse carries a pin and places pin-frame takes, as copies of own data, or is no result', () => {
  const take = (/** @type {unknown} */ f) => takeOutImplied(section(f), { frame: 'compact', implied: true });
  assert.equal(take({ cols: 8, pin: 7 }), null, 'a pin that is no object');
  assert.equal(take({ cols: 8, pin: ['edit'] }), null, 'a pin that is a list');
  assert.equal(take({ cols: 8, pin: throwing({ by: 'edit' }) }), null, 'a pin a trap makes unreadable');
  assert.equal(take({ cols: 8, places: 'a' }), null, 'places that are no object');
  assert.equal(take({ cols: 8, places: throwing({}) }), null, 'places a trap makes unreadable');
  let ran = 0;
  const by = { get() { ran += 1; return 'ghost'; }, enumerable: true, configurable: true };
  const held = Object.defineProperty({ reason: 'moved' }, 'by', Object.assign(Object.create(null), by));
  const places = { a: { col: 1 } };
  const inverse = take({ cols: 8, pin: held, places });
  assert.deepEqual(inverse, { op: 'pin-frame', frame: 'compact', pin: { reason: 'moved' }, places: { a: { col: 1 } } });
  assert.equal(ran, 0, 'an accessor in the pin never runs');
  assert.notEqual(inverse?.places, places, 'the inverse holds a copy, not the stored places');
});

test('the inverse of taking out an implied frame stores it back through pin-frame', () => {
  const compact = { cols: 8, pin: { by: 'edit', reason: 'moved' }, places: { a: { area: [1, 1, 2, 9] } } };
  const s = { id: 's', blocks: [{ id: 'a' }], layout: { frames: {
    wide: { ref: true, cols: 24, places: { a: { area: [1, 1, 2, 25] } } }, compact } } };
  const takeOutOp = { op: 'pin-frame', frame: 'compact', implied: true };
  const out = applyOp(/** @type {any} */ (s), /** @type {any} */ (takeOutOp));
  assert.ok(!Object.hasOwn(out.section.layout.frames, 'compact'));
  const back = applyOp(out.section, /** @type {any} */ (out.inverse));
  assert.deepEqual(back.section.layout.frames.compact, compact);
});
