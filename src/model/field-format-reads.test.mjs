import assert from 'node:assert/strict';
import test from 'node:test';
import { FieldFormatError, formatFieldValue } from './field-format.js';

/** @param {unknown} value @param {unknown} config @param {unknown} [surface] */
const format = (value, config, surface) => formatFieldValue(value, /** @type {never} */ (config),
  /** @type {never} */ (surface));
/** @param {unknown} value @returns {Record<PropertyKey, unknown>} */
const loose = (value) => /** @type {Record<PropertyKey, unknown>} */ (value);

/** A proxy over `target` that counts each trap by key under `tag`. @param {object} target
 * @param {Map<string, number>} reads @param {string} tag */
function counted(target, reads, tag) {
  /** @param {string} name @param {PropertyKey} key */
  const tick = (name, key) => reads.set(`${tag} ${name}:${String(key)}`,
    (reads.get(`${tag} ${name}:${String(key)}`) ?? 0) + 1);
  return new Proxy(target, {
    get(t, key, r) { tick('get', key); return Reflect.get(t, key, r); },
    getOwnPropertyDescriptor(t, key) { tick('describe', key); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { tick('keys', ''); return Reflect.ownKeys(t); },
    has(t, key) { tick('has', key); return Reflect.has(t, key); },
  });
}

/** @param {Map<string, number>} reads @param {string} what */
function onceEach(reads, what) {
  assert.ok(reads.size > 0, `${what}: something is read`);
  for (const [key, count] of reads) {
    assert.equal(key.includes(' get:') || key.includes(' has:'), false, `${what}: ${key} is got`);
    assert.equal(count, 1, `${what}: ${key} once`);
  }
}

test('config, options and a stored list are each described once per call, and nothing is got', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  const options = counted({ first: 'First', later: 'Later' }, reads, 'options');
  const config = counted({ type: 'list', options, maxWidth: 40 }, reads, 'config');
  assert.equal(format(counted(['later', 'first'], reads, 'list'), config), 'Later, First');
  onceEach(reads, 'list');
  assert.equal(reads.get('list describe:length'), 1);
  reads.clear();
  const shared = counted(['One', 'Two'], reads, 'shared');
  assert.equal(format(shared, counted({ type: 'list', options: shared }, reads, 'config'), 'tui'), 'One; Two');
  onceEach(reads, 'a list that is also its options');
  reads.clear();
  const self = { type: 'enum', options: /** @type {unknown} */ (null) };
  const proxy = counted(self, reads, 'self');
  self.options = proxy;
  assert.throws(() => format('type', proxy), { name: 'FieldFormatError', path: 'config.options' });
  onceEach(reads, 'a config that is its own options');
});

test('a config passed as its own rich value is still described once', () => {
  /** @type {Map<string, number>} */ const reads = new Map();
  const both = counted({ type: 'rich-text', fallback: 'none' }, reads, 'both');
  assert.equal(format(both, both), 'none');
  onceEach(reads, 'a config that is its own value');
});

test('an empty unknown config key is refused', () => {
  assert.throws(() => format(1, { type: 'number', '': 1 }), { name: 'FieldFormatError', path: 'config' });
  assert.throws(() => format(1, { type: 'rich-text', '': 1 }), { name: 'FieldFormatError', path: 'config' });
});

test('a lying length or a key past it never hides or adds an item', () => {
  const lyingLength = new Proxy(['a', 'b'], { get: (t, key, r) => key === 'length' ? 1 : Reflect.get(t, key, r) });
  assert.equal(format(lyingLength, { type: 'list' }), 'a, b');
  const pastLength = new Proxy(['a', 'b'], {
    ownKeys: () => ['0', '1', '2', 'length'],
    getOwnPropertyDescriptor: (t, key) => key === '2'
      ? { value: 'c', enumerable: true, configurable: true, writable: true } : Reflect.getOwnPropertyDescriptor(t, key),
  });
  assert.equal(format(pastLength, { type: 'list' }), '—');
  assert.equal(format(['a', , ], { type: 'list' }), '—');
  assert.equal(format('b', { type: 'enum', options: lyingLength }), 'b');
  assert.throws(() => format('a', { type: 'enum', options: ['a', , ] }), { path: 'config.options' });
  assert.equal(format('length', { type: 'enum', options: { length: 'Long' } }), 'Long');
  assert.equal(format(['length'], { type: 'list', options: { length: 'Long', other: 'Other' } }), 'Long');
});

test('a revoked or throwing proxy is refused as config or options and falls back as a stored list', () => {
  const revoked = () => { const { proxy, revoke } = Proxy.revocable({}, {}); revoke(); return proxy; };
  const deadList = () => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy; };
  const boom = () => { throw new Error('trap ran'); };
  const throwing = (/** @type {object} */ target) =>
    new Proxy(target, { ownKeys: boom, getOwnPropertyDescriptor: boom });
  /** @param {() => unknown} run @param {string} path */
  const refused = (run, path) => assert.throws(run, (error) => {
    assert.ok(error instanceof FieldFormatError, String(error));
    assert.equal(/** @type {FieldFormatError} */ (error).path, path);
    return true;
  });
  refused(() => format(1, revoked()), 'config');
  refused(() => format(1, throwing({ type: 'number' })), 'config');
  refused(() => format('a', { type: 'enum', options: revoked() }), 'config.options');
  refused(() => format('a', { type: 'enum', options: deadList() }), 'config.options');
  refused(() => format('a', { type: 'enum', options: throwing(['a']) }), 'config.options');
  refused(() => format('a', { type: 'enum', options: throwing({ a: 'A' }) }), 'config.options');
  for (const value of [deadList(), throwing(['a']), revoked()]) {
    assert.deepEqual(['web', 'email', 'tui'].map((s) => format(value, { type: 'list' }, s)), ['—', '—', '-']);
  }
});

test('a null-prototype value is never coerced', () => {
  const bare = Object.create(null);
  assert.throws(() => format(1, { type: 'number', fallback: bare }), { path: 'config.fallback' });
  assert.throws(() => format(1, { type: 'currency', currency: bare }), { path: 'config.currency' });
  assert.throws(() => format(1, { type: 'number', maxWidth: bare }), { path: 'config.maxWidth' });
  assert.throws(() => format('a', { type: 'enum', options: { a: bare } }), { path: 'config.options' });
  assert.throws(() => format('a', { type: bare }), { path: 'config.type' });
  for (const type of ['date', 'number', 'currency', 'boolean', 'url', 'email', 'list']) {
    assert.equal(format(bare, { type }), '—');
    assert.equal(format([bare], { type }), '—');
  }
  assert.equal(format(bare, { type: 'enum', options: ['a'] }), '—');
});

const PLANTED = { type: 'number', fallback: 'planted', maxWidth: 1, currency: 'USD', options: ['planted'],
  path: 'planted', name: 'planted', ok: true, done: true, segment: 'planted', index: 0 };

test('a key on Object.prototype, Array.prototype or String.prototype supplies and catches nothing', () => {
  const proto = loose(Object.prototype), arrays = loose(Array.prototype), strings = loose(String.prototype);
  let set = 0;
  const setter = { set() { set += 1; }, configurable: true };
  /** @type {Map<number, unknown>} */ const out = new Map();
  try {
    for (const [key, value] of Object.entries(PLANTED)) proto[key] = value;
    for (const key of ['0', '1', '2']) Object.defineProperty(arrays, key, setter);
    Array.prototype.length = 3;
    for (const key of ['0', '1', '2', '3']) strings[key] = '9';
    out.set(0, format(1.2, { type: 'currency', currency: 'USD' })).set(1, format(['a', , ], { type: 'list' }))
      .set(2, format(1234.5, { type: 'number' })).set(3, format('2024-02-29', { type: 'date' }, 'email'))
      .set(4, format(['b', 'a'], { type: 'list', options: { a: 'A', b: 'B' } })).set(5, format('-1', { type: 'list' }));
    try { format(1, {}); } catch (error) { out.set(6, error); }
    try { format(1, { type: 'enum' }); } catch (error) { out.set(7, error); }
  } finally {
    for (const key of Object.keys(PLANTED)) delete proto[key];
    for (const key of ['0', '1', '2']) delete arrays[key];
    Array.prototype.length = 0;
    for (const key of ['0', '1', '2', '3']) delete strings[key];
  }
  assert.equal(Array.prototype.length, 0);
  for (const key of Object.keys(PLANTED)) assert.equal(Object.hasOwn(Object.prototype, key), false);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => out.get(i)),
    ['USD 1.20', '—', '1,234.5', '29 Feb 2024', 'B, A', '—']);
  assert.equal(/** @type {FieldFormatError} */ (out.get(6)).path, 'config.type');
  assert.equal(/** @type {FieldFormatError} */ (out.get(7)).path, 'config.options');
  assert.equal(Object.hasOwn(/** @type {object} */ (out.get(7)), 'path'), true);
  assert.equal(set, 0);
});

const CASES = /** @type {[unknown, unknown, string?][]} */ ([
  ['2024-02-29', { type: 'date' }, 'email'], [-1234567.125, { type: 'number' }], [1.005, { type: 'currency',
    currency: 'USD' }], ['EUR -1234.5', { type: 'currency' }], [true, { type: 'boolean' }, 'tui'],
  ['https://Example.com/a', { type: 'url' }], [' A@Example.COM ', { type: 'email' }],
  ['x', { type: 'enum', options: { x: 'Ex' } }], [['b', 'a'], { type: 'list', options: ['a', 'b'] }, 'tui'],
  ['界界界界 wide', { type: 'rich-text', maxWidth: 5 }, 'tui'], ['  A‮\tB  ', { type: 'rich-text', maxWidth: 2 }],
  [undefined, { type: 'number', fallback: ' none\t here ' }],
]);

test('replaced String, RegExp, Array, Map, Set, WeakMap, Number, Math and iterator members change no answer', () => {
  const want = CASES.map(([value, config, surface]) => format(value, config, surface));
  const segments = Object.getPrototypeOf(new Intl.Segmenter('en').segment(''));
  /** @type {[object, PropertyKey][]} */
  const swapped = [[String.prototype, 'replace'], [String.prototype, 'split'], [String.prototype, 'slice'],
    [String.prototype, 'trim'], [String.prototype, 'padEnd'], [String.prototype, 'padStart'],
    [String.prototype, 'indexOf'], [String.prototype, 'startsWith'], [String.prototype, 'repeat'],
    [RegExp.prototype, 'test'], [RegExp.prototype, 'exec'], [RegExp.prototype, Symbol.replace],
    [RegExp.prototype, Symbol.split], [Array.prototype, 'push'], [Array.prototype, 'join'],
    [Array.prototype, 'includes'], [Array.prototype, Symbol.iterator], [Map.prototype, 'get'], [Map.prototype, 'set'],
    [Map.prototype, 'has'], [Set.prototype, 'has'], [WeakMap.prototype, 'get'], [WeakMap.prototype, 'set'],
    [Number, 'isSafeInteger'], [Number, 'isFinite'], [Number, 'isInteger'], [Math, 'abs'], [Array, 'isArray'],
    [Reflect, 'getOwnPropertyDescriptor'], [Reflect, 'ownKeys'], [Object, 'hasOwn'], [segments, Symbol.iterator],
    [globalThis, 'Number'], [globalThis, 'String'], [globalThis, 'Boolean'], [globalThis, 'BigInt']];
  const saved = swapped.map(([owner, key]) => Object.getOwnPropertyDescriptor(owner, key));
  const regexIndex = RegExp.prototype.exec;
  /** @type {unknown[]} */ const got = [];
  try {
    for (let i = 0; i < swapped.length; i++) {
      Object.defineProperty(swapped[i][0], swapped[i][1], { value() { throw new Error('replaced member ran'); },
        writable: true, configurable: true });
    }
    for (let i = 0; i < CASES.length; i++) got[i] = format(CASES[i][0], CASES[i][1], CASES[i][2]);
  } finally {
    for (let i = 0; i < swapped.length; i++) {
      Object.defineProperty(swapped[i][0], swapped[i][1], /** @type {PropertyDescriptor} */ (saved[i]));
    }
  }
  assert.equal(RegExp.prototype.exec, regexIndex);
  assert.deepEqual(got, want);
  assert.deepEqual(want.slice(0, 5), ['29 Feb 2024', '-1,234,567.125', 'USD 1.01', 'EUR -1,234.50', 'true']);
});
