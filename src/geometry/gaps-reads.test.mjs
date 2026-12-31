// Areas and lists of areas are read as own data: no prototype, getter or trap decides a gap or a mark.
import assert from 'node:assert/strict';
import test from 'node:test';
import { gaps as gapsOf, equalGaps as marksOf, spacingMarks as bothOf } from './gaps.js';

/** Send runtime input through the boundary even when it fails the declared types.
 * @param {unknown} a @param {unknown} b */
const gaps = (a, b) => gapsOf(/** @type {any} */ (a), /** @type {any} */ (b));
/** @param {unknown} target @param {unknown} others @param {unknown} axis */
const equalGaps = (target, others, axis) => marksOf(/** @type {any} */ (target), /** @type {any} */ (others),
  /** @type {any} */ (axis));
/** @param {unknown} target @param {unknown} others */
const spacingMarks = (target, others) => bothOf(/** @type {any} */ (target), /** @type {any} */ (others));

const NONE = { col: null, row: null };
const target = () => [1, 4, 2, 6];
const sides = () => [[1, 1, 2, 2], [1, 8, 2, 10]];
const marked = [
  { axis: 'cols', from: 2, to: 4, n: 2, lo: 1, hi: 2 },
  { axis: 'cols', from: 6, to: 8, n: 2, lo: 1, hi: 2 },
];

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens. Array.prototype is a list, so an
 * index planted on it grows its length: that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length;
  const had = Object.getOwnPropertyDescriptor(proto, key);
  // Descriptors with no prototype, so a planted Object.prototype.get or set cannot spoil them.
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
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

test('a hole is no line and no area, whatever Array.prototype holds', () => {
  polluted(Array.prototype, 1, 5, () => {
    assert.deepEqual(gaps([1, 1, 2, 3], [1, , 2, 6]), NONE, 'a hole in an area is not filled from Array.prototype');
  });
  assert.deepEqual(equalGaps(target(), [[1, 1, 2, 2], , [1, 8, 2, 10]], 'cols'), marked, 'a hole is skipped');
  polluted(Array.prototype, 1, [1, 7, 2, 7], () => {
    assert.deepEqual(equalGaps(target(), [[1, 1, 2, 2], , [1, 8, 2, 10]], 'cols'), marked,
      'a hole is not an area from Array.prototype');
  });
  polluted(Object.prototype, 'get', () => 9, () => {
    assert.deepEqual(equalGaps(target(), sides(), 'cols'), marked, 'Object.prototype.get makes no mark an accessor');
  });
  const sparse = sides();
  sparse.length = 2 ** 32 - 1;
  assert.deepEqual(equalGaps(target(), sparse, 'cols'), marked, 'trailing holes are read past, not walked');
});

test('a getter is never run: a line or area behind one is not there', () => {
  let runs = 0;
  const line = [1, 5, 2, 6];
  Object.defineProperty(line, 1, { get() { runs += 1; return 5; }, enumerable: true });
  const others = [[1, 1, 2, 2]];
  Object.defineProperty(others, 1, { get() { runs += 1; return [1, 8, 2, 10]; }, enumerable: true });
  assert.deepEqual(gaps([1, 1, 2, 3], line), NONE);
  assert.deepEqual(equalGaps(target(), others, 'cols'), []);
  assert.equal(runs, 0);
});

test('an area is four finite lines, each start at or before its end; anything else has no gap', () => {
  assert.deepEqual(gaps([1, 1, 2, 3], [1, Infinity, 2, Infinity]), NONE, 'an infinite line');
  assert.deepEqual(gaps([1, 1, 2, 3], [1, '5', 2, 6]), NONE, 'a line is a number');
  assert.deepEqual(gaps([1, 5, 2, 3], [1, 4, 2, 6]), NONE, 'a column start after its end');
  assert.deepEqual(gaps([1, 1, 2, 3, 9], [1, 5, 2, 6]), NONE, 'five lines');
  assert.deepEqual(gaps({ 0: 1, 1: 1, 2: 2, 3: 3, length: 4 }, [1, 5, 2, 6]), NONE, 'a list-like');
  assert.deepEqual(gaps(null, [1, 5, 2, 6]), NONE);
  assert.deepEqual(gaps([1, 1, 2, 3], undefined), NONE);
  const far = Number.MAX_VALUE;
  assert.deepEqual(gaps([1, -far, 2, -far], [1, far, 2, far]), NONE, 'a gap that overflows is no gap');
  assert.deepEqual(equalGaps(target(), [[1, -Infinity, 2, -Infinity], [1, Infinity, 2, Infinity]], 'cols'), [],
    'infinite gaps are not equal gaps');
  assert.deepEqual(equalGaps([1, -far, 2, -far / 2], [[1, -far, 2, -far / 2], [1, far, 2, far]], 'cols'), [],
    'overflowing gaps are not equal gaps');
  assert.deepEqual(gaps([1, 1, 2, 3], [1, 5, 2, 6]), { col: { n: 2, from: 3, to: 5 }, row: null });
  assert.deepEqual(gaps([0, 0.5, 10, 20.5], [0, 30.5, 10, 40]), { col: { n: 10, from: 20.5, to: 30.5 }, row: null },
    'fractional and zero lines still measure, as pixel edges do');
});

test('an axis is cols or rows, never a key Object.prototype holds', () => {
  const axes = ['__proto__', 'constructor', 'toString', 'diag', undefined];
  for (let i = 0; i < axes.length; i += 1) assert.deepEqual(equalGaps(target(), sides(), axes[i]), [], String(axes[i]));
  polluted(Object.prototype, 'diag', [1, 3, 0, 2], () => {
    assert.deepEqual(equalGaps(target(), sides(), 'diag'), []);
  });
});

test('a hostile proxy reads as no data instead of throwing', () => {
  const hostile = [throwing([1, 1, 2, 3]), revoked(), throwing([]), throwing([1, 1, 2, 3], undefined)];
  for (let i = 0; i < hostile.length; i += 1) {
    const bad = hostile[i];
    assert.deepEqual(gaps(bad, [1, 5, 2, 6]), NONE);
    assert.deepEqual(gaps([1, 5, 2, 6], bad), NONE);
    assert.deepEqual(equalGaps(bad, sides(), 'cols'), []);
    assert.deepEqual(equalGaps(target(), bad, 'rows'), []);
    assert.deepEqual(spacingMarks(target(), bad), []);
    assert.deepEqual(equalGaps(target(), [sides()[0], bad, sides()[1]], 'cols'), marked, 'a bad item is skipped');
  }
  const lie = { value: '2', writable: true, enumerable: false, configurable: false };
  const lying = new Proxy([], {
    getOwnPropertyDescriptor: (t, key) => (key === 'length' ? lie : Reflect.getOwnPropertyDescriptor(t, key)),
  });
  assert.deepEqual(equalGaps(target(), lying, 'cols'), [], 'a length that is not a number is no list');
});

test('a list length is read once, and only as own data', () => {
  let reads = 0;
  const others = new Proxy(sides(), {
    get: (t, key, r) => { if (key === 'length') reads += 1; return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor: (t, key) => {
      if (key === 'length') reads += 1;
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.deepEqual(spacingMarks(target(), others), marked);
  assert.equal(reads, 1);
});

test('replaced Array.prototype members change no mark', () => {
  polluted(Array.prototype, 'push', function () { return 0; }, () => {
    assert.deepEqual(equalGaps(target(), sides(), 'cols'), marked);
  });
  polluted(Array.prototype, Symbol.iterator, function* () {}, () => {
    assert.deepEqual(equalGaps(target(), sides(), 'cols'), marked);
    assert.deepEqual(spacingMarks(target(), sides()), marked);
  });
  polluted(Array.prototype, 'flatMap', () => { throw new Error('flatMap'); }, () => {
    assert.deepEqual(equalGaps([1, 1, 2, 2], [[1, 4, 2, 5], [1, 7, 2, 9]], 'cols').length, 2);
  });
});
