import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as focalApi from './focal.js';

// Hostile inputs are not Focal or Crop by type, which is the point: the API is read as untyped here.
const { clampFocal, computeCoverCrop, focalInsideCrop, focalObjectPosition, isFocal, nudgeFocalByDelta } =
  /** @type {any} */ (focalApi);

/** Run fn with `key` planted on `proto`, then put back what was there. @param {object} proto
 * @param {PropertyKey} key @param {unknown} value @param {() => void} fn */
function planted(proto, key, value, fn) {
  const was = Object.getOwnPropertyDescriptor(proto, key);
  Object.defineProperty(proto, key, { value, configurable: true, writable: true });
  try {
    fn();
  } finally {
    if (was) Object.defineProperty(proto, key, was);
    else delete (/** @type {any} */ (proto))[key];
  }
}

const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([0.25, 0.75], {});
  revoke();
  return proxy;
};

/** A focal whose index 0 is a getter: it counts its runs and returns, or throws, what next() says.
 * @param {(n: number) => unknown} next */
function getterFocal(next) {
  const runs = { n: 0 }, focal = [0, 0.75];
  Object.defineProperty(focal, 0, { enumerable: true, get: () => (runs.n++, next(runs.n)) });
  return { focal, runs };
}

test('a revoked proxy is no focal, clamps to the center, and holds nothing, without a throw', () => {
  assert.equal(isFocal(revoked()), false);
  assert.deepEqual(clampFocal(revoked()), [0.5, 0.5]);
  assert.equal(focalObjectPosition(revoked()), '50% 50%');
  assert.deepEqual(nudgeFocalByDelta(revoked(), 0, 0, 100, 100), [0.5, 0.5]);
  assert.deepEqual(computeCoverCrop(100, 100, 100, 100, revoked()), [0, 0, 1, 1]);
  assert.equal(focalInsideCrop(revoked(), [0, 0, 1, 1]), false);
  assert.equal(focalInsideCrop([0.5, 0.5], revoked()), false);
});

test('a throwing proxy trap or getter is read as no coordinate, never thrown', () => {
  const trap = new Proxy([0.25, 0.75], { getOwnPropertyDescriptor() { throw new Error('trap'); },
    get() { throw new Error('trap'); } });
  assert.equal(isFocal(trap), false);
  assert.deepEqual(clampFocal(trap), [0.5, 0.5]);
  assert.equal(focalInsideCrop(trap, [0, 0, 1, 1]), false);
  const { focal } = getterFocal(() => { throw new Error('getter'); });
  assert.equal(isFocal(focal), false);
  assert.deepEqual(clampFocal(focal), [0.5, 0.75]);
});

test('a descriptor trap that removes Array.from and throws resets both focal coordinates', () => {
  const from = Array.from;
  let traps = 0;
  const focal = new Proxy([0.25, 0.75], {
    getOwnPropertyDescriptor(target, key) {
      if (key !== '1') return Reflect.getOwnPropertyDescriptor(target, key);
      traps++;
      Array.from = null;
      throw new Error('trap');
    },
  });
  let fallback, plain;
  try {
    fallback = clampFocal(focal);
    plain = clampFocal([0.25, 0.75]);
  } finally {
    Array.from = from;
  }
  assert.equal(traps, 1);
  assert.deepEqual(fallback, [0.5, 0.5]);
  assert.deepEqual(plain, [0.25, 0.75]);
});

test('an accessor coordinate never runs, so it cannot pass the check and then change', () => {
  const { focal, runs } = getterFocal((n) => (n === 1 ? 0.25 : NaN));
  assert.equal(isFocal(focal), false);
  assert.deepEqual(clampFocal(focal), [0.5, 0.75]);
  assert.equal(focalInsideCrop(focal, [0, 0, 1, 1]), false);
  assert.equal(runs.n, 0);
});

test('a hole is no coordinate, even with Array.prototype or Object.prototype planted', () => {
  planted(Array.prototype, 1, 0.9, () => {
    assert.equal(isFocal([0.25, ,]), false);
    assert.deepEqual(clampFocal([0.25, ,]), [0.25, 0.5]);
    assert.equal(focalObjectPosition([]), '50% 50%');
  });
  planted(Object.prototype, 0, 0.1, () => {
    assert.deepEqual(clampFocal({}), [0.5, 0.5]);
    assert.deepEqual(clampFocal([]), [0.5, 0.5]);
    assert.deepEqual(nudgeFocalByDelta([], 0, 0, 100, 100), [0.5, 0.5]);
  });
  planted(Array.prototype, 2, 1, () => {
    assert.equal(focalInsideCrop([0.5, 0.5], [0, 0, , 1]), false);
  });
});

test('a crop or focal that is not a list of numbers holds nothing, and no valueOf runs', () => {
  assert.equal(focalInsideCrop({ 0: 0.5, 1: 0.5 }, [0, 0, 1, 1]), false);
  assert.equal(focalInsideCrop([0.5, 0.5], { 0: 0, 1: 0, 2: 1, 3: 1 }), false);
  assert.equal(focalInsideCrop([0.5, 0.5], 7), false);
  let runs = 0;
  const half = { valueOf: () => (runs++, 0.5) };
  assert.equal(focalInsideCrop([half, 0.5], [0, 0, 1, 1]), false);
  assert.equal(focalInsideCrop([0.5, 0.5], [0, 0, half, 1]), false);
  assert.equal(focalInsideCrop(['0.5', 0.5], [0, 0, 1, 1]), false);
  assert.equal(runs, 0);
});

test('a list length is read once: a trap that throws on a second read still gives the focal', () => {
  let reads = 0;
  const focal = new Proxy([0.25, 0.75], {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length' && ++reads > 1) throw new Error('second length read');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.equal(isFocal(focal), true);
  assert.equal(reads, 1);
});

test('a list whose own length is not 0 to 2^32 - 1 supplies no coordinate', () => {
  /** @param {unknown} length */
  const spoofed = (length) => new Proxy([0.25, 0.75], {
    getOwnPropertyDescriptor(target, key) {
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'length' ? { ...entry, value: length } : entry;
    },
  });
  for (const length of [2 ** 32, -1, 1.5, NaN, '2']) {
    assert.deepEqual(clampFocal(spoofed(length)), [0.5, 0.5], String(length));
    assert.equal(isFocal(spoofed(length)), false, String(length));
    assert.equal(focalInsideCrop(spoofed(length), [0, 0, 1, 1]), false, String(length));
    assert.equal(focalInsideCrop([0.5, 0.5], spoofed(length)), false, String(length));
  }
  const unreadable = new Proxy([0.25, 0.75], {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length') throw new Error('length');
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(clampFocal(unreadable), [0.5, 0.5]);
});

test('own data still reads: plain, frozen and proxied lists keep their coordinates', () => {
  assert.equal(isFocal([0.25, 0.75]), true);
  assert.equal(isFocal(Object.freeze([0.25, 0.75])), true);
  assert.equal(isFocal(new Proxy([0.25, 0.75], {})), true);
  assert.equal(isFocal([0.25]), false);
  assert.equal(isFocal([0.25, 0.75, 0]), false);
  assert.equal(isFocal({ 0: 0.25, 1: 0.75, length: 2 }), false);
  assert.deepEqual(clampFocal(new Proxy([0.25, 0.75], {})), [0.25, 0.75]);
  assert.ok(focalInsideCrop(new Proxy([0.5, 0.5], {}), new Proxy([0, 0, 1, 1], {})));
});
