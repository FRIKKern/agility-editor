import assert from 'node:assert/strict';
import test from 'node:test';
import { compareSurfaceSupport, getSurfaceCapabilities, supportsSurfaceFeature } from './surface-capabilities.js';

/** A record whose own `id` is counted each time its descriptor is read. @param {unknown} id */
function counted(id) {
  const reads = { id: 0 };
  const record = new Proxy({ id }, {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'id') reads.id++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
    get() { return assert.fail('a surface was read past its descriptor'); },
  });
  return { record, reads };
}

/** Replaces `owner[key]` for one run of `body`, then puts it back as it was. @param {any} owner
 * @param {PropertyKey} key @param {unknown} value @param {() => void} body */
function replaced(owner, key, value, body) {
  const saved = Object.getOwnPropertyDescriptor(owner, key);
  Object.defineProperty(owner, key, { value, writable: true, configurable: true });
  try {
    body();
  } finally {
    if (saved) Object.defineProperty(owner, key, saved);
    else delete owner[key];
  }
}

test('reads a record\'s id once per call, even when the same record is passed twice', () => {
  const { record, reads } = counted('mail');
  assert.deepEqual(compareSurfaceSupport(record, record), { from: 'email', to: 'email', changes: [] });
  assert.equal(reads.id, 1);
  assert.equal(supportsSurfaceFeature(record, 'actions.links'), true);
  assert.equal(reads.id, 2);
  const other = counted('epub');
  assert.equal(compareSurfaceSupport(record, other.record).to, 'epub');
  assert.deepEqual([reads.id, other.reads.id], [3, 1]);
});

test('a proxy trap that throws, or a revoked proxy, is a record with no id', () => {
  const thrown = { reason: 'a forged throw' };
  const hostile = new Proxy({ id: 'web' }, { getOwnPropertyDescriptor() { throw thrown; } });
  const { proxy: revoked, revoke } = Proxy.revocable({ id: 'web' }, {});
  revoke();
  for (const record of [hostile, revoked]) {
    assert.throws(() => getSurfaceCapabilities(record), RangeError);
    assert.throws(() => supportsSurfaceFeature(record, 'layout.grid'), RangeError);
    assert.throws(() => compareSurfaceSupport('web', record), RangeError);
    assert.throws(() => compareSurfaceSupport(record, 'web'), RangeError);
  }
  // A descriptor trap's own reads that throw are refused the same way.
  const forged = new Proxy({ id: 'web' }, {
    getOwnPropertyDescriptor() { return { get value() { throw thrown; }, enumerable: true, configurable: true }; },
  });
  assert.throws(() => getSurfaceCapabilities(forged), RangeError);
});

test('a hidden or inherited id is no id, and an own accessor id still refuses without running', () => {
  const hidden = Object.defineProperty({}, 'id', { value: 'web', enumerable: false });
  assert.throws(() => getSurfaceCapabilities(hidden), RangeError);
  assert.throws(() => compareSurfaceSupport('web', hidden), RangeError);
  assert.throws(() => getSurfaceCapabilities(Object.create({ id: 'web' })), RangeError);
  const accessor = Object.defineProperty({}, 'id', { get: () => assert.fail('id getter ran'), enumerable: false });
  assert.throws(() => getSurfaceCapabilities(accessor), TypeError);
  assert.throws(() => compareSurfaceSupport(accessor, accessor), TypeError);
  assert.equal(getSurfaceCapabilities(Object.assign(Object.create(null), { id: 'tui' })).id, 'tui');
});

test('feature paths keep their exact meaning', () => {
  assert.equal(supportsSurfaceFeature('web', 'layout.grid'), true);
  assert.equal(supportsSurfaceFeature('pdf-print', 'layout.paginated'), true);
  for (const feature of ['layout', 'layout.', '.grid', 'layout..grid', 'layout.grid.', 'a.b.c.d', 'layout.mode',
    'id.length', 'tier.x', '__proto__.grid', 'layout.__proto__', 'stage1.constructor', '']) {
    assert.equal(supportsSurfaceFeature('web', feature), false, feature);
  }
});

test('built-ins replaced after load pick no surface, feature or comparison row', () => {
  const report = compareSurfaceSupport('web', 'tui');
  replaced(Object, 'getOwnPropertyDescriptor', () => ({ value: 'web', writable: true, enumerable: true,
    configurable: true }), () => {
    assert.throws(() => getSurfaceCapabilities({}), RangeError);
    assert.equal(supportsSurfaceFeature('web', 'layout.paginated'), false);
  });
  replaced(Object, 'hasOwn', () => true, () => {
    assert.throws(() => getSurfaceCapabilities('constructor'), RangeError);
    assert.throws(() => getSurfaceCapabilities({ id: '__proto__' }), RangeError);
  });
  replaced(String.prototype, 'split', () => ['layout', 'grid'], () => {
    assert.equal(supportsSurfaceFeature('pdf-print', 'nothing'), false);
    assert.equal(supportsSurfaceFeature('pdf-print', 'layout.paginated'), true);
  });
  replaced(String.prototype, 'slice', () => 'grid', () => {
    assert.equal(supportsSurfaceFeature('web', 'layout.paginated'), false);
  });
  replaced(Object, 'entries', () => [], () => assert.deepEqual(compareSurfaceSupport('web', 'tui'), report));
  replaced(Array.prototype, 'push', () => 0, () => assert.deepEqual(compareSurfaceSupport('web', 'tui'), report));
  replaced(Array.prototype, Symbol.iterator, function* nothing() {}, () => {
    assert.deepEqual(compareSurfaceSupport('web', 'tui'), report);
  });
  replaced(Object, 'freeze', (/** @type {unknown} */ value) => value, () => {
    assert.ok(Object.isFrozen(compareSurfaceSupport('web', 'tui').changes));
  });
  replaced(Map.prototype, 'has', () => true, () => assert.equal(getSurfaceCapabilities({ id: 'docx' }).id, 'docx'));
  replaced(Map.prototype, 'get', () => 'web', () => assert.equal(getSurfaceCapabilities({ id: 'epub' }).id, 'epub'));
  assert.deepEqual(compareSurfaceSupport('web', 'tui'), report);
});

test('an Array.prototype index setter or Object.prototype get and set cannot take a comparison row', () => {
  const report = compareSurfaceSupport('email', 'markdown-svg');
  const length = Object.getOwnPropertyDescriptor(Array.prototype, 'length');
  /** @type {[object, string, PropertyDescriptor | undefined][]} */ const saved = [
    [Object.prototype, 'get', Object.getOwnPropertyDescriptor(Object.prototype, 'get')],
    [Object.prototype, 'set', Object.getOwnPropertyDescriptor(Object.prototype, 'set')],
    [Array.prototype, '0', Object.getOwnPropertyDescriptor(Array.prototype, '0')],
  ];
  /** @type {unknown[]} */ const taken = [];
  /** @param {unknown} value */
  const data = (value) => /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true,
    configurable: true });
  /** @type {unknown} */ let rows, first, tui;
  try {
    Object.defineProperty(Array.prototype, '0', /** @type {PropertyDescriptor} */ ({ __proto__: null,
      get: () => 'planted', set: (/** @type {unknown} */ value) => { taken.push(value); }, configurable: true }));
    Object.defineProperty(Object.prototype, 'get', data(() => 'planted'));
    Object.defineProperty(Object.prototype, 'set', data(() => {}));
    rows = compareSurfaceSupport('email', 'markdown-svg');
    first = Reflect.getOwnPropertyDescriptor(/** @type {any} */ (rows).changes, '0');
    tui = getSurfaceCapabilities({ id: 'tui' }).id;
  } finally {
    for (const [owner, key, entry] of saved) {
      Reflect.deleteProperty(owner, key);
      if (entry) Reflect.defineProperty(owner, key, entry);
    }
    if (length) Reflect.defineProperty(Array.prototype, 'length', length);
  }
  assert.equal(Array.prototype.length, 0);
  assert.equal(Object.hasOwn(Array.prototype, '0'), false);
  assert.deepEqual(taken, []);
  assert.ok(first && Object.hasOwn(first, 'value'), 'the first row is the list\'s own data');
  assert.deepEqual(rows, report);
  assert.equal(tui, 'tui');
});

test('a trap that replaces RangeError or TypeError still gets the real error, never its own value', () => {
  const real = { RangeError, TypeError };
  const leaked = { leaked: true };
  /** @param {'RangeError' | 'TypeError'} name @param {PropertyDescriptor | null} answer */
  const swapping = (name, answer) => new Proxy({ id: 'web' }, {
    getOwnPropertyDescriptor() {
      globalThis[name] = /** @type {any} */ (function Forged() { return leaked; });
      if (answer) return answer;
      throw leaked;
    },
  });
  const accessor = { get() { return 'web'; }, enumerable: true, configurable: true };
  /** @type {[() => unknown, ErrorConstructor, 'RangeError' | 'TypeError'][]} */ const cases = [
    [() => getSurfaceCapabilities(swapping('RangeError', null)), real.RangeError, 'RangeError'],
    [() => compareSurfaceSupport('web', swapping('RangeError', null)), real.RangeError, 'RangeError'],
    [() => supportsSurfaceFeature(swapping('TypeError', accessor), 'layout.grid'), real.TypeError, 'TypeError'],
    [() => getSurfaceCapabilities(swapping('TypeError', accessor)), real.TypeError, 'TypeError'],
  ];
  for (const [call, kind, name] of cases) {
    /** @type {unknown} */ let caught;
    try {
      call();
    } catch (error) {
      caught = error;
    } finally {
      globalThis.RangeError = real.RangeError;
      globalThis.TypeError = real.TypeError;
    }
    assert.notEqual(caught, leaked, name);
    assert.ok(caught instanceof kind, name);
  }
});
