// Alt events and the areas mirrorArea mirrors are read as own data: no prototype, getter, valueOf, replaced
// built-in or trap decides a mirrored pull, and an area given twice is read once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mirrorsPull, mirrorSpan as span, mirrorArea as mirror } from './resize-mirror.js';

/** Send runtime input through the boundary even when it fails the declared types. */
const mirrorArea = (/** @type {unknown[]} */ ...args) => Reflect.apply(mirror, undefined, args);
const mirrorSpan = (/** @type {unknown[]} */ ...args) => Reflect.apply(span, undefined, args);
const pulls = (/** @type {unknown} */ e) => mirrorsPull(/** @type {any} */ (e), null);
const nan = (/** @type {number[]} */ list, /** @type {number[]} */ at) => at.every((i) => Number.isNaN(list[i]));

/** @param {object} target */
const throwing = (target) => new Proxy(target, {
  get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, has() { throw new Error('trap'); },
  getOwnPropertyDescriptor() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); },
});
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};

test('symbols, throwing and revoked proxies are no data and never throw', () => {
  const sym = Symbol('line');
  assert.ok(nan(mirrorSpan(sym, 9, 2, 1, 1, 25), [0, 1]));
  assert.ok(nan(mirrorSpan(5, 9, 2n, 1, 1, 25), [0, 1]));
  assert.ok(nan(mirrorArea('e', [2, 5, 4, 9], [2, 5, 4, sym], 1, 25), [1, 3]));
  assert.ok(nan(mirrorArea('se', [2, 5, 4, 9], [2, 5, 4, 11], sym, sym), [1, 3]));
  assert.equal(pulls(throwing({ altKey: true })), false);
  assert.equal(pulls(null), false);
  const all = (/** @type {number[]} */ out) => nan(out, [0, 1, 2, 3]);
  assert.ok(all(mirrorArea('se', throwing([2, 5, 4, 9]), throwing([2, 5, 4, 11]), 1, 25)));
  assert.ok(all(mirrorArea('se', revoked(), revoked(), 1, 25)));
});

test('built-ins replaced after load change no mirror', () => {
  const want = [2, 3, 6, 11];
  const run = () => mirrorArea('se', [3, 5, 5, 9], [3, 5, 6, 11], 1, 25);
  /** @type {[object, PropertyKey, unknown][]} */
  const swaps = [
    [Math, 'max', () => 0], [Math, 'min', () => 0], [Math, 'floor', () => 0],
    [String.prototype, 'includes', () => false], [Array, 'isArray', () => false],
    [Array.prototype, Symbol.iterator, function* lines() { yield 7; }],
    [Object, 'getOwnPropertyDescriptor', () => undefined], [Object, 'hasOwn', () => false],
    [Map.prototype, 'get', () => undefined], [Map.prototype, 'has', () => true], [Map.prototype, 'set', () => null],
    [globalThis, 'Map', class { get() {} has() { return true; } set() {} }],
  ];
  for (const [target, key, value] of swaps) {
    const had = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(target, key));
    /** @type {unknown} */ let got;
    Object.defineProperty(target, key, { ...had, value });
    try {
      got = (() => { try { return run(); } catch (error) { return error; } })();
    } finally {
      Object.defineProperty(target, key, had);
    }
    assert.deepEqual(got, want, `replacing ${String(key)} changed the mirror`);
  }
  let alt;
  const had = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Object, 'getOwnPropertyDescriptor'));
  Object.defineProperty(Object, 'getOwnPropertyDescriptor', { ...had, value: () => ({ value: false }) });
  try {
    alt = mirrorsPull({ altKey: true }, null);
  } finally {
    Object.defineProperty(Object, 'getOwnPropertyDescriptor', had);
  }
  assert.equal(alt, true);
  assert.deepEqual(mirrorSpan(5, 9, -3, 1, 1, 25), [6, 8]);
});
