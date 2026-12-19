import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { decodeDocSnapshot, encodeDocSnapshot, migrateSnapshotVersion } from './doc-snapshot.js';

// One own-data read per object per call: no getter, planted prototype member, lying list, trap or swapped built-in
// decides the text or a refusal. The budget and depth are doc-snapshot-budget-reads.test.mjs.

/** @type {Record<PropertyKey, unknown>} */ const objectProto = /** @type {object} */ (Object.prototype);
/** @param {string} json */
const wire = (json) => `{"checksum":"sha256:${createHash('sha256').update(json).digest('hex')}","snapshot":${json}}`;
const SNAPSHOT = { doc: { id: 'draft', sections: [{ id: 's', blocks: [{ id: 'p', type: 'paragraph', text: 'Hi' }] }] },
  schema: { fields: [{ name: 'title', type: 'text' }] }, values: { title: 'Hello' },
  surfaces: { mail: { preheader: 'Read on' }, web: { frame: 'wide' } }, version: 1 };
const RAW = encodeDocSnapshot(SNAPSHOT);
/** @param {string} pattern */
const refused = (pattern) => new RegExp(`^TypeError: Invalid document snapshot: ${pattern}`);

/** A proxy that counts every trap. @param {object} target @param {Record<string, number>} counts */
function counted(target, counts) {
  /** @type {ProxyHandler<object>} */ const handler = {};
  const names = ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor', 'get', 'has', 'apply', 'construct'];
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    handler[name] = (/** @type {unknown[]} */ ...args) => {
      counts[name] = (counts[name] ?? 0) + 1;
      return Reflect.apply(/** @type {Function} */ (Reflect[name]), undefined, args);
    };
  }
  return new Proxy(target, handler);
}
/** @param {Record<string, number>} counts */
const total = (counts) => Object.values(counts).reduce((a, b) => a + b, 0);

test('planted Object.prototype members never run or supply a value', () => {
  const planted = ['doc', 'version', 'surfaces', 'schema', 'values', 'id', 'value', 'enumerable', 'get', 'length',
    'blocks', 'toJSON', '0'];
  let ran = 0;
  /** @type {unknown[]} */ let got = [];
  try {
    for (let i = 0; i < planted.length; i++) {
      Object.defineProperty(Object.prototype, planted[i], /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, get() { ran++; return 'planted'; } }));
    }
    got = [encodeDocSnapshot(SNAPSHOT), decodeDocSnapshot(RAW).version, migrateSnapshotVersion(SNAPSHOT).version];
  } finally {
    for (let i = 0; i < planted.length; i++) delete objectProto[planted[i]];
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, [RAW, 2, 2]);
});

test('a planted prototype id never makes a prototype name a block id in a section\'s places', () => {
  const json = '{"doc":{"sections":[{"blocks":[{"type":"x"}],"layout":{"frames":{"wide":{"places":'
    + '{"__proto__":{"area":[1,1,2,2]}}}}}}]},"version":2}';
  /** @type {unknown[]} */ const got = [];
  try {
    Object.defineProperty(Object.prototype, 'id', { configurable: true, writable: true, value: '__proto__' });
    for (const run of [() => encodeDocSnapshot(JSON.parse(json)), () => decodeDocSnapshot(wire(json))]) {
      try { got.push(run()); } catch (error) { got.push(error instanceof Error ? error.message : error); }
    }
  } finally {
    delete objectProto.id;
  }
  assert.deepEqual(got, Array(2).fill(
    'Invalid document snapshot: snapshot.doc.sections[0].layout.frames.wide.places contains an unsafe key'));
});

test('swapped built-ins change no text and no refusal', () => {
  const typed = Object.getPrototypeOf(Uint8Array.prototype), iterator = Object.getPrototypeOf([].values());
  /** @type {[object, PropertyKey][]} */ const swaps = [
    [JSON, 'parse'], [JSON, 'stringify'], [Reflect, 'ownKeys'], [Reflect, 'getOwnPropertyDescriptor'],
    [Reflect, 'getPrototypeOf'], [Reflect, 'defineProperty'], [Object, 'getOwnPropertyDescriptor'],
    [Object, 'hasOwn'], [Object, 'keys'], [Object, 'entries'], [Object, 'fromEntries'], [Array, 'isArray'],
    [Array, 'from'], [Array.prototype, 'sort'], [Array.prototype, 'map'], [Array.prototype, 'join'],
    [Array.prototype, Symbol.iterator], [iterator, 'next'], [Set.prototype, 'has'], [Set.prototype, 'add'],
    [Map.prototype, 'set'], [WeakMap.prototype, 'get'], [TextEncoder.prototype, 'encode'], [typed, 'set'],
    [DataView.prototype, 'getUint32'],
    [DataView.prototype, 'setUint32'], [Number.prototype, 'toString'], [String.prototype, 'padStart'],
    [Number, 'isFinite'], [Number, 'isInteger'], [Math, 'ceil'], [Math, 'floor'], [RegExp.prototype, 'exec'],
  ];
  const bad = { doc: { list: [1, 2], ok: true }, version: 3 };
  /** @type {PropertyDescriptor[]} */ const saved = [];
  /** @type {unknown[]} */ const got = [];
  let ran = 0;
  for (let i = 0; i < swaps.length; i++) saved[i] = Object.getOwnPropertyDescriptor(swaps[i][0], swaps[i][1]);
  const length = Object.getOwnPropertyDescriptor(typed, 'length');
  try {
    for (let i = 0; i < swaps.length; i++) {
      Object.defineProperty(swaps[i][0], swaps[i][1], { ...saved[i], value() { ran++; throw new Error('swapped'); } });
    }
    Object.defineProperty(typed, 'length', { ...length, get() { ran++; return 0; } });
    got.push(encodeDocSnapshot(SNAPSHOT), decodeDocSnapshot(RAW).surfaces, migrateSnapshotVersion(SNAPSHOT, 1).version);
    try { encodeDocSnapshot(bad); } catch (error) { got.push(error instanceof TypeError && error.message); }
  } finally {
    for (let i = 0; i < swaps.length; i++) Object.defineProperty(swaps[i][0], swaps[i][1], saved[i]);
    Object.defineProperty(typed, 'length', length);
  }
  assert.equal(ran, 0);
  assert.deepEqual(got, [RAW, { email: { preheader: 'Read on' }, web: { frame: 'wide' } }, 1,
    'Invalid document snapshot: unsupported schema version']);
});

test('each object is listed and each key described once per call, a shared subtree included', () => {
  /** @type {Record<string, number>[]} */ const [shared, list, root] = [{}, {}, {}];
  const items = counted([1, { deep: 'x' }], list), part = counted({ items, label: 'shared' }, shared);
  const snapshot = counted({ doc: { a: part, b: part, c: [part, items] }, version: 2 }, root);
  for (let call = 0; call < 2; call++) {
    for (const counts of [shared, list, root]) for (const key of Object.keys(counts)) delete counts[key];
    const text = encodeDocSnapshot(snapshot);
    assert.equal(JSON.parse(text).snapshot.doc.c[1][1].deep, 'x');
    assert.deepEqual(root, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 2 });
    assert.deepEqual(shared, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 2 });
    assert.deepEqual(list, { getPrototypeOf: 1, ownKeys: 1, getOwnPropertyDescriptor: 3 });
  }
});

test('a callable proxy is refused before a trap runs', () => {
  /** @type {Record<string, number>} */ const traps = {};
  const callable = counted(() => 0, traps);
  assert.throws(() => encodeDocSnapshot({ doc: { run: callable } }), refused('snapshot\\.doc\\.run must be plain'));
  assert.throws(() => encodeDocSnapshot(callable), refused('snapshot must be plain JSON data'));
  assert.equal(total(traps), 0);
});

test('a trap that throws or a revoked proxy is our refusal with its path, never the trap\'s error', () => {
  const thrower = (/** @type {string} */ trap) => new Proxy({}, { [trap]: () => { throw new RangeError(); } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => encodeDocSnapshot({ doc: { x: thrower('ownKeys') } }), refused('snapshot\\.doc\\.x must be'));
  assert.throws(() => encodeDocSnapshot({ doc: { x: thrower('getPrototypeOf') } }), refused('snapshot\\.doc\\.x '));
  assert.throws(() => encodeDocSnapshot({ doc: { x: proxy } }), refused('snapshot\\.doc\\.x must be plain'));
  const ghost = new Proxy({}, { ownKeys: () => ['a'], getOwnPropertyDescriptor: () => { throw new RangeError('t'); } });
  assert.throws(() => encodeDocSnapshot({ doc: ghost }), refused('snapshot\\.doc\\.a needs enumerable data'));
});

test('a listed key with no descriptor differs from an own undefined value', () => {
  const ghost = new Proxy({}, { ownKeys: () => ['gone'], getOwnPropertyDescriptor: () => undefined });
  assert.throws(() => encodeDocSnapshot({ doc: ghost }), refused('snapshot\\.doc\\.gone needs enumerable data'));
  assert.throws(() => encodeDocSnapshot({ doc: { gone: undefined } }), refused('snapshot\\.doc\\.gone must be plain'));
  assert.throws(() => encodeDocSnapshot({ doc: [undefined] }), refused('snapshot\\.doc\\[0\\] must be plain'));
});

test('a lying list length or a stray key is refused before an item is described', () => {
  let coerced = 0;
  const hooks = { valueOf() { coerced++; return 1; }, toString() { coerced++; return '1'; } };
  const lengths = [hooks, '1', -1, 1.5, 2 ** 32, NaN];
  for (let i = 0; i < lengths.length; i++) {
    /** @type {Record<string, number>} */ const traps = {};
    const lying = new Proxy([7], { getOwnPropertyDescriptor(target, key) {
      traps[String(key)] = (traps[String(key)] ?? 0) + 1;
      const entry = Reflect.getOwnPropertyDescriptor(target, key);
      return key === 'length' ? { ...entry, value: lengths[i] } : entry;
    } });
    assert.throws(() => encodeDocSnapshot({ doc: { lying } }), refused('snapshot\\.doc\\.lying must be a dense'));
    assert.deepEqual(traps, { length: 1 });
  }
  assert.equal(coerced, 0);
  /** @type {Record<string, number>} */ const stray = {};
  const holed = [1, 2];
  delete holed[1];
  Object.defineProperty(holed, 'x', { value: 3, enumerable: true });
  assert.throws(() => encodeDocSnapshot({ doc: counted(holed, stray) }), refused('snapshot\\.doc must be a dense'));
  assert.equal(stray.getOwnPropertyDescriptor, 1);
  const symbol = Object.assign([1], { [Symbol('s')]: 2 });
  assert.throws(() => encodeDocSnapshot({ doc: symbol }), refused('snapshot\\.doc must be a dense'));
});

test('a refusal stops the walk: no later member is read', () => {
  /** @type {Record<string, number>} */ const later = {};
  const doc = { a: Object.defineProperty({}, 'x', { get: () => 1, enumerable: true }), b: counted({}, later) };
  assert.throws(() => encodeDocSnapshot({ doc }), refused('snapshot\\.doc\\.a\\.x needs enumerable data'));
  assert.equal(total(later), 0);
});

test('escapes survive as written', () => {
  const doc = { text: ' \u0000\ud800"\\', key: { '\u0001': 'x' } };
  const encoded = encodeDocSnapshot({ doc });
  assert.ok(encoded.includes('"\u2028\\u0000\\ud800\\"\\\\"') && encoded.includes('"\\u0001":"x"'), encoded);
  assert.deepEqual(decodeDocSnapshot(encoded).doc, doc);
});
