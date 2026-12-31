import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './portable-envelope-read.js';
import { parseEnvelope, serializeEnvelope, validateEnvelope } from './portable-envelope.js';

// One own-data read per object per call: no getter, prototype member, lying list, trap or swapped built-in decides a
// finding or the text, and data past the budget or depth is a finding of ours.

/** Hostile input, typed as what the module is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);
/** @type {Record<PropertyKey, unknown>} */ const objectProto = as(Object.prototype);
const arrayLength = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Array.prototype, 'length'));
const SavedTypeError = TypeError;

const block = () => ({ type: 'paragraph', id: 'p', text: 'Hi' });
const docOf = (blocks = [block()]) => ({ type: 'page', blocks });
/** @param {unknown} [doc] */
const envelopeOf = (doc = docOf()) => ({ version: 1, doc, schema: { type: 'page', fields: [{ name: 'title',
  type: 'string', title: 'Title' }] }, values: { title: 'Hello' }, surfaces: { web: {} } });
/** @param {unknown} doc @param {unknown} [opts] */
const serialize = (doc, opts) => serializeEnvelope(doc, as(opts));
const RAW = serializeEnvelope(envelopeOf());
const BARE = serializeEnvelope(docOf());
/** @param {string} path @param {RegExp} message */
const json = (path, message) => (/** @type {unknown[]} */ issues) => issues.length === 1
  && /** @type {{ code: string, path: string, message: string }} */ (issues[0]).code === 'envelope-json'
  && /** @type {{ path: string }} */ (issues[0]).path === path && message.test(/** @type {{ message: string }} */
    (issues[0]).message);

test('the baseline validates and writes the same text both ways', () => {
  assert.deepEqual(validateEnvelope(envelopeOf()), []);
  assert.equal(serialize(parseEnvelope(RAW)), RAW);
  assert.equal(parseEnvelope(BARE).version, 1);
});

test('planted Object.prototype getters never run or supply a value', () => {
  const planted = ['title', 'type', 'binding', 'layout', 'blocks', 'sections', 'required', 'web', 'fields',
    'version', 'id', 'mode', 'value', 'get', 'enumerable', 'schema', 'values', 'surfaces', 'doc'];
  let ran = 0;
  /** @type {[unknown[], { code: string }[], string, string] | []} */ let got = [];
  const untitled = envelopeOf();
  untitled.schema.fields = [as({ name: 'title', type: 'string' })];
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, /** @type {PropertyDescriptor} */ ({ __proto__: null,
        configurable: true, get() { ran++; return 'planted'; } }));
    }
    got = [validateEnvelope(envelopeOf()), validateEnvelope(untitled), serialize(envelopeOf()), serialize(docOf())];
  } finally {
    for (const key of planted) delete objectProto[key];
  }
  assert.equal(ran, 0);
  assert.deepEqual(got[0], []);
  assert.deepEqual(got[1]?.map((issue) => issue.code), ['field-schema']);
  assert.deepEqual(got.slice(2), [RAW, BARE]);
});

/** A proxy that counts its traps. @param {object} value @param {Record<string, number>} counts */
function counted(value, counts) {
  return new Proxy(value, {
    ownKeys: (t) => { counts.ownKeys++; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, k) => { counts.describe++; return Reflect.getOwnPropertyDescriptor(t, k); },
    get: (t, k, r) => { counts.get++; return k === 'version' ? 2 : Reflect.get(t, k, r); },
    has: (t, k) => { counts.has++; return Reflect.has(t, k); },
    getPrototypeOf: (t) => { counts.proto++; return Reflect.getPrototypeOf(t); },
  });
}
const zero = () => ({ ownKeys: 0, describe: 0, get: 0, has: 0, proto: 0 });

test('each object is listed once and each key described once per call, aliases included', () => {
  const page = zero(), list = zero(), root = zero();
  const blocks = counted([block()], list), doc = counted(docOf(as(blocks)), page);
  const envelope = counted({ ...envelopeOf(doc), values: { title: 'Hello', again: doc, list: blocks } }, root);
  for (let call = 0; call < 2; call++) {
    for (const counts of [page, list, root]) Object.assign(counts, zero());
    assert.deepEqual(validateEnvelope(envelope), []);
    assert.deepEqual(root, { ownKeys: 1, describe: 5, get: 0, has: 0, proto: 1 });
    assert.deepEqual(page, { ownKeys: 1, describe: 2, get: 0, has: 0, proto: 1 });
    assert.deepEqual(list, { ownKeys: 1, describe: 2, get: 0, has: 0, proto: 1 });
  }
  for (const counts of [page, list]) Object.assign(counts, zero());
  const raw = serialize(doc, { values: { again: doc, list: blocks } });
  assert.deepEqual([page, list], [{ ownKeys: 1, describe: 2, get: 0, has: 0, proto: 1 },
    { ownKeys: 1, describe: 2, get: 0, has: 0, proto: 1 }]);
  assert.equal(parseEnvelope(raw).doc.blocks[0].id, 'p');
  assert.equal(serialize(envelope), serialize({ ...envelopeOf(), values: { title: 'Hello', again: docOf(),
    list: [block()] } }));
});

test('a page that replaces built-ins changes no finding or text', () => {
  const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
  /** @type {[object, PropertyKey, PropertyDescriptor][]} */ const saved = [];
  /** @param {object} owner @param {PropertyKey[]} keys @param {unknown} value */
  const swap = (owner, keys, value) => {
    for (let i = 0; i < keys.length; i++) {
      saved[saved.length] = [owner, keys[i], /** @type {PropertyDescriptor} */ (describe(owner, keys[i]))];
      define(owner, keys[i], { configurable: true, writable: true, value });
    }
  };
  const boom = () => { throw new Error('a live built-in was called'); };
  /** @type {unknown[]} */ let got = [];
  try {
    swap(String.prototype, ['trim', 'replace', 'split', 'slice', 'indexOf', 'startsWith', Symbol.iterator], boom);
    swap(Array.prototype, ['map', 'join', 'flatMap', 'every', 'entries', 'push', 'sort', 'includes', 'some',
      'filter', 'forEach', Symbol.iterator], boom);
    swap(Set.prototype, ['has', 'add', 'delete', Symbol.iterator], boom);
    swap(WeakMap.prototype, ['get', 'set', 'has'], boom);
    swap(RegExp.prototype, ['exec', 'test', Symbol.replace], boom);
    swap(Object, ['keys', 'getOwnPropertyNames', 'getOwnPropertySymbols', 'getPrototypeOf', 'hasOwn', 'create',
      'getOwnPropertyDescriptor'], boom);
    swap(Reflect, ['ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'defineProperty', 'apply', 'construct'],
      boom);
    swap(JSON, ['stringify', 'parse'], boom);
    swap(Array, ['isArray'], boom);
    swap(Number, ['isFinite', 'isInteger'], boom);
    swap(globalThis, ['TypeError', 'Set', 'WeakMap'], boom);
    let refused;
    try { serialize({ blocks: [], late: undefined }); } catch (error) { refused = error; }
    got = [validateEnvelope(envelopeOf()), serialize(envelopeOf()), serialize(docOf()), parseEnvelope(RAW).version,
      refused];
  } finally {
    for (let i = saved.length - 1; i >= 0; i--) define(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got.slice(0, 4), [[], RAW, BARE, 1]);
  assert.ok(got[4] instanceof SavedTypeError);
  assert.match(/** @type {Error} */ (got[4]).message, /at doc\.late: expected plain JSON data/);
});

test('revoked and throwing proxies are findings of ours, never a trap\'s throw', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const keys = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  const entry = new Proxy({ a: 1 }, { getOwnPropertyDescriptor() { throw new Error('trap'); } });
  const proto = new Proxy({}, { getPrototypeOf() { throw new Error('trap'); } });
  for (const bad of [proxy, keys, proto]) {
    assert.ok(json('doc', /plain JSON data/)(validateEnvelope(envelopeOf(bad))));
    assert.throws(() => serialize(bad), { name: 'TypeError', message: /^Invalid portable envelope at doc: / });
    assert.throws(() => serialize(docOf(), bad), { name: 'TypeError', message: /at opts: expected an options/ });
  }
  assert.ok(json('doc.a', /plain JSON data/)(validateEnvelope(envelopeOf(entry))));
  assert.ok(json('', /plain JSON data/)(validateEnvelope(proxy)));
});

test('a list whose keys and length disagree is refused before an item is read', () => {
  let items = 0;
  const lying = new Proxy([block()], {
    getOwnPropertyDescriptor: (t, k) => {
      if (k !== 'length') items++;
      return k === 'length' ? { value: 2, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  const sym = Object.assign([block()], { [Symbol('extra')]: 1 });
  const extra = Object.assign([block()], { extra: 1 });
  const holeAndExtra = Object.assign([block(), , block()], { extra: 1 });
  for (const blocks of [lying, sym, extra, holeAndExtra]) {
    assert.ok(json('doc.blocks', /dense array/)(validateEnvelope(envelopeOf(docOf(as(blocks))))));
  }
  assert.equal(items, 0);
  const accessor = Object.defineProperty([block()], 0, { get: () => block(), enumerable: true });
  assert.ok(json('doc.blocks[0]', /enumerable data/)(validateEnvelope(envelopeOf(docOf(as(accessor))))));
  let ran = 0;
  try {
    Object.defineProperty(Array.prototype, 0, { configurable: true, get: () => { ran++; return block(); } });
    assert.deepEqual(validateEnvelope(envelopeOf(docOf([]))), []);
    assert.equal(ran, 0);
  } finally {
    delete as(Array.prototype)[0];
    Object.defineProperty(Array.prototype, 'length', arrayLength);
  }
});

test('a cycle is a finding, a shared chain is read once, and the depth cap holds through aliases', () => {
  /** @type {Record<string, unknown>} */ const self = { type: 'page', blocks: [] };
  self.self = self;
  assert.ok(json('doc.self', /cyclic/)(validateEnvelope(envelopeOf(self))));
  const counts = zero();
  /** @type {unknown} */ let node = counted({ leaf: 1 }, counts);
  for (let i = 0; i < 10; i++) node = { left: node, right: node };
  assert.deepEqual(validateEnvelope({ ...envelopeOf(), values: { node } }), []);
  assert.deepEqual(counts, { ownKeys: 1, describe: 1, get: 0, has: 0, proto: 1 });

  /** @param {number} n */
  const nest = (n) => {
    /** @type {unknown} */ let v = 1;
    for (let i = 0; i < n; i++) v = { v };
    return v;
  };
  assert.deepEqual(validateEnvelope({ deep: nest(DEPTH - 1) }).map((issue) => issue.code), ['envelope-version']);
  assert.match(validateEnvelope({ deep: nest(DEPTH) })[0].message, /nests over 512 deep/);
  const sub = nest(DEPTH - 5);
  const aliased = validateEnvelope({ a: sub, b: { w: { x: { y: { z: { q: { r: sub } } } } } } });
  assert.ok(json('b.w.x.y.z.q.r', /nests over/)(aliased));
});

test('every value and key counts against the budget, a shared subtree at its whole size, and only per call', () => {
  // root 1 + 1 key, big 1 + (n + 1) keys, n items: 2n + 4 steps.
  /** @param {number} n */
  const at = (n) => ({ big: Array(n).fill(0) });
  const fit = (STEPS - 4) / 2;
  for (let call = 0; call < 2; call++) {
    assert.deepEqual(validateEnvelope(at(fit)).map((issue) => issue.code), ['envelope-version']);
  }
  assert.match(validateEnvelope(at(fit + 1))[0].message, /over 250000 reads/);
  // Each alias of { a: 1 } costs 3 steps, as the text writes it each time: 4k + 4 steps, not 2k + 6.
  const shared = { a: 1 }, k = 70000;
  assert.match(validateEnvelope({ big: Array(k).fill(shared) })[0].message, /over 250000 reads/);
  assert.throws(() => serialize({ blocks: Array(k).fill(shared) }), /over 250000 reads/);
  assert.equal(serialize(docOf()), BARE);
});

test('the copy is what is checked and written, so a trap cannot answer twice', () => {
  const doc = new Proxy(docOf(), { get: (t, k, r) => k === 'blocks' ? 'other' : Reflect.get(t, k, r) });
  const envelope = new Proxy(envelopeOf(doc), { get: (t, k, r) => k === 'version' ? 2 : Reflect.get(t, k, r) });
  assert.deepEqual(validateEnvelope(envelope), []);
  assert.equal(serialize(envelope), RAW);
  assert.equal(serialize(doc), BARE);
});

test('no test leaves a global changed', () => {
  assert.equal(objectProto.title, undefined);
  assert.equal(as(Array.prototype)[0], undefined);
  assert.equal(Array.prototype.length, 0);
  assert.equal(typeof JSON.stringify, 'function');
  assert.equal(globalThis.TypeError, SavedTypeError);
});
