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

/** Runs `run` with `key` set on `proto`, and takes it off again whatever happens; an index planted on
 * Array.prototype grows its length, so that is put back too.
 * @param {object} proto @param {PropertyKey} key @param {unknown} value @param {() => void} run */
function polluted(proto, key, value, run) {
  const length = Array.prototype.length, had = Object.getOwnPropertyDescriptor(proto, key);
  const data = (/** @type {object} */ fields) => Object.assign(Object.create(null), fields);
  Object.defineProperty(proto, key, data({ value, configurable: true, writable: true, enumerable: false }));
  try {
    run();
  } finally {
    delete proto[/** @type {keyof object} */ (key)];
    if (had) Object.defineProperty(proto, key, data(had));
    Array.prototype.length = length;
  }
  assert.equal(Array.prototype.length, 0);
}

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

test('a prototype supplies no Alt and no line', () => {
  polluted(Object.prototype, 'altKey', true, () => {
    assert.equal(pulls({}), false, 'Object.prototype.altKey holds no Alt');
    assert.equal(pulls(Object.create({ altKey: true })), false, 'an inherited altKey is not own to the event');
  });
  polluted(Array.prototype, 3, 9, () => {
    const out = mirrorArea('n', [3, 5, 5, 9], [2, 5, 5], 1, 25);
    assert.deepEqual(out.slice(0, 3), [2, 5, 6]);
    assert.ok(nan(out, [3]), 'a missing line is not one from Array.prototype');
  });
  polluted(Array.prototype, 1, 5, () => {
    assert.ok(nan(mirrorArea('e', [2, , 4, 9], [2, 5, 4, 11], 1, 25), [1, 3]), 'a hole at the press is no line');
  });
  assert.deepEqual(mirrorArea('e', [2, 5, 4, 9], [2, 5, 4, 11], 1, 25), [2, 3, 4, 11]);
});

test('a getter, valueOf or method of the input never runs', () => {
  let runs = 0;
  const alt = Object.defineProperty({}, 'altKey', { get() { runs += 1; return true; }, enumerable: true });
  assert.equal(pulls(alt), false, 'an altKey getter is no Alt');
  const area = [2, 5, 4];
  Object.defineProperty(area, 3, { get() { runs += 1; return 11; }, enumerable: true });
  assert.ok(nan(mirrorArea('e', [2, 5, 4, 9], area, 1, 25), [1, 3]), 'a getter line is no line');
  const sly = { valueOf() { runs += 1; return 5; } };
  assert.ok(nan(mirrorSpan(sly, 9, 2, 1, 1, 25), [0, 1]), 'an object with valueOf is no number');
  assert.ok(nan(mirrorArea('e', [2, sly, 4, 9], [2, 5, 4, 11], 1, 25), [1, 3]), 'nor is it a line');
  const dir = { includes() { runs += 1; return true; } };
  assert.deepEqual(mirrorArea(dir, [2, 5, 4, 9], [2, 5, 4, 11], 1, 25), [2, 5, 4, 11], 'a dir that is no string');
  assert.equal(runs, 0);
});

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

test('an area given as press and snap is read once: each line and its length one descriptor, no get', () => {
  /** @type {Map<PropertyKey, number>} */ const described = new Map();
  let gets = 0;
  const area = new Proxy([2, 5, 4, 9], {
    getOwnPropertyDescriptor(target, key) {
      described.set(key, (described.get(key) ?? 0) + 1);
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get(target, key, receiver) { gets += 1; return Reflect.get(target, key, receiver); },
  });
  assert.deepEqual(mirrorArea('se', area, area, 1, 25), [2, 5, 4, 9]);
  assert.deepEqual([...described].sort(), [['0', 1], ['1', 1], ['2', 1], ['3', 1], ['length', 1]]);
  assert.equal(gets, 0, 'no get trap, iterator or prototype read');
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
