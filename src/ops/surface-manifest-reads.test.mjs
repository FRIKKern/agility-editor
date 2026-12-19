import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import * as manifest from './surface-manifest.js';
import { DEPTH, STEPS } from './surface-manifest-read.js';

// Caller data of any shape, as a host may pass it.
const buildSurfaceManifest = /** @type {(input: unknown, options?: unknown) =>
  ReturnType<typeof manifest.buildSurfaceManifest>} */ (manifest.buildSurfaceManifest);
const fingerprintSurfaceSnapshot = /** @type {(doc: unknown, schema?: unknown) =>
  ReturnType<typeof manifest.fingerprintSurfaceSnapshot>} */ (manifest.fingerprintSurfaceSnapshot);

const doc = { _rev: '1', fields: { title: 'Kites' }, blocks: [{ type: 'heading', id: 'title', text: 'Kites' }] };
const schema = { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] };
const base = fingerprintSurfaceSnapshot(doc, schema);

/** The one finding a refused manifest carries. @param {unknown} input @param {unknown} [options] */
const refusal = (input, options) => {
  const manifest = buildSurfaceManifest(input, options);
  assert.equal(manifest.ready, false);
  assert.equal(manifest.findings.length, 1);
  return manifest.findings[0];
};

/** A proxy over `target` that counts every trap it meets. @param {object} target */
function counted(target) {
  /** @type {Map<string, number>} */ const calls = new Map();
  /** @param {string} name */
  const bump = (name) => calls.set(name, (calls.get(name) ?? 0) + 1);
  const proxy = new Proxy(target, {
    get: (t, k) => (bump('get'), Reflect.get(t, k)),
    has: (t, k) => (bump('has'), Reflect.has(t, k)),
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (bump(`describe:${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
  });
  return { proxy, calls };
}

test('an alias across the doc and the options is read once, by descriptor, and copied apart', () => {
  const { proxy, calls } = counted(structuredClone(schema));
  const one = fingerprintSurfaceSnapshot({ ...doc, fields: { ...doc.fields }, extra: proxy }, proxy);
  assert.equal(calls.get('ownKeys'), 1);
  assert.equal(calls.get('getPrototypeOf'), 1);
  assert.equal(calls.get('describe:fields'), 1);
  assert.equal(calls.get('get'), undefined);
  assert.equal(one.sourceFingerprint, fingerprintSurfaceSnapshot({ ...doc, extra: schema }, schema).sourceFingerprint);
  const { proxy: source, calls: seen } = counted(structuredClone(doc));
  const manifest = buildSurfaceManifest(source, { schema, evidence: { web: { checkpoint: source } } });
  assert.equal(seen.get('ownKeys'), 1);
  assert.equal(seen.get('get'), undefined);
  assert.equal(manifest.surfaces.web.blockers[0], 'artifact-invalid');
});

test('a getter never runs and a planted Object.prototype member never supplies a value', () => {
  let ran = 0;
  const input = { ...doc };
  Object.defineProperty(input, 'blocks', { enumerable: true, get: () => (ran++, []) });
  assert.deepEqual(refusal(input), { code: 'manifest-data', path: 'doc',
    message: 'expected enumerable data properties' });
  assert.equal(ran, 0);
  const { fields: _fields, ...bare } = doc;
  const clean = fingerprintSurfaceSnapshot(bare, schema);
  /** @type {unknown[]} */ const got = [];
  Object.assign(Object.prototype, { fields: { title: 'planted' }, enumerable: true });
  try {
    got.push(fingerprintSurfaceSnapshot(bare, schema));
    got.push(refusal(Object.defineProperty({ ...doc }, '_rev', { value: '1', enumerable: false })));
  } finally {
    Reflect.deleteProperty(Object.prototype, 'fields');
    Reflect.deleteProperty(Object.prototype, 'enumerable');
  }
  assert.deepEqual(got, [clean,
    { code: 'manifest-data', path: 'doc', message: 'expected enumerable data properties' }]);
});

test('symbol keys, holes, callables and non-finite numbers are refused as main refuses them', () => {
  assert.deepEqual(refusal({ ...doc, [Symbol('x')]: 1 }), { code: 'manifest-data', path: 'doc',
    message: 'expected string keys' });
  const holes = [1, , 3];
  holes.length = 5;
  assert.deepEqual(refusal({ ...doc, holes }), { code: 'manifest-data', path: 'doc.holes',
    message: 'expected a dense list' });
  assert.equal(refusal({ ...doc, n: NaN }).path, 'doc.n');
  let touched = 0;
  const trap = new Proxy(() => {}, { get: () => touched++, ownKeys: () => (touched++, []),
    getPrototypeOf: () => (touched++, null), getOwnPropertyDescriptor: () => void touched++ });
  assert.deepEqual(refusal({ ...doc, fn: trap }), { code: 'manifest-data', path: 'doc.fn',
    message: 'expected acyclic JSON data' });
  assert.deepEqual(refusal(doc, { schema: trap }).path, 'options.schema');
  assert.equal(touched, 0);
  /** @type {Record<string, unknown>} */ const cyclic = { ...doc };
  cyclic.self = cyclic;
  assert.equal(refusal(cyclic).message, 'expected acyclic JSON data');
});

test('a list with a vast length is refused without reading an item', () => {
  const vast = [];
  vast.length = 2 ** 32 - 1;
  const { proxy, calls } = counted(vast);
  assert.deepEqual(refusal({ ...doc, vast: proxy }), { code: 'manifest-data', path: 'doc.vast',
    message: 'expected a dense list' });
  assert.equal(calls.get('describe:length'), 1);
  assert.equal(calls.get('describe:0'), undefined);
});

test('a trap that throws gives a fresh TypeError, never what it threw', () => {
  const thrown = new Error('mine');
  const bad = new Proxy({}, { ownKeys() { throw thrown; } });
  assert.throws(() => buildSurfaceManifest({ ...doc, bad }), (error) => error !== thrown &&
    error instanceof TypeError && error.message === 'cannot be read as JSON data');
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => fingerprintSurfaceSnapshot(doc, proxy), /cannot be read as JSON data/);
});

test('a shared subtree costs its size each time it is met, its lists their length included', () => {
  /** @type {unknown} */ let node = { leaf: 'x' };
  for (let i = 0; i < 40; i++) node = { a: node, b: node };
  const started = Date.now();
  const found = refusal({ ...doc, node });
  assert.equal(found.message, `expected JSON data within ${STEPS} reads`);
  assert.match(found.path, /^doc\.node(\.[ab])+/);
  assert.ok(Date.now() - started < 5000);
  // Each meeting of a shared empty list costs its visit, its one own key and its length: four with its slot.
  const empty = [];
  const fits = Array.from({ length: Math.floor(STEPS / 5) }, () => empty);
  assert.equal(buildSurfaceManifest({ ...doc, fits }).findings.length, 0);
  const over = Array.from({ length: Math.floor(STEPS / 4) + 1 }, () => empty);
  assert.equal(refusal({ ...doc, over }).message, `expected JSON data within ${STEPS} reads`);
});

test('nesting past DEPTH is a refusal, not a stack overflow, and a list length sits a level deeper', () => {
  /** @type {unknown} */ let deep = 'end';
  for (let i = 0; i < DEPTH * 4; i++) deep = { deep };
  assert.equal(refusal({ ...doc, deep }).message, `expected JSON data nested at most ${DEPTH} deep`);
  /** @type {unknown} */ let list = [];
  /** @type {unknown} */ let record = {};
  for (let i = 0; i < DEPTH; i++) [list, record] = [{ list }, { record }];
  assert.throws(() => fingerprintSurfaceSnapshot(doc, list), { name: 'TypeError',
    message: `schema${'.list'.repeat(DEPTH)}: expected JSON data nested at most ${DEPTH} deep` });
  assert.equal(fingerprintSurfaceSnapshot(doc, record).fieldFingerprint.length, 71);
});

test('built-ins replaced after load change nothing', () => {
  const saved = { sort: Array.prototype.sort, ownKeys: Reflect.ownKeys, stringify: JSON.stringify,
    describe: Reflect.getOwnPropertyDescriptor };
  Array.prototype.sort = function () { return this; };
  Reflect.ownKeys = () => [];
  Reflect.getOwnPropertyDescriptor = () => undefined;
  JSON.stringify = () => '"planted"';
  /** @type {unknown} */ let got;
  try {
    got = fingerprintSurfaceSnapshot({ blocks: doc.blocks, _rev: '1', fields: doc.fields }, schema);
  } finally {
    Object.assign(Array.prototype, { sort: saved.sort });
    Object.assign(Reflect, { ownKeys: saved.ownKeys, getOwnPropertyDescriptor: saved.describe });
    JSON.stringify = saved.stringify;
  }
  assert.deepEqual(got, base);
});

/** Runs `get` with `members` planted on `target`, removed again before any assertion. @param {object} target
 * @param {Record<string, unknown>} members @param {() => unknown} get */
function planted(target, members, get) {
  const before = new Map(Object.keys(members).map((key) => [key, Object.getOwnPropertyDescriptor(target, key)]));
  for (const key of Object.keys(members)) Object.defineProperty(target, key, { value: members[key], configurable: true,
    writable: true, enumerable: false });
  try {
    return get();
  } finally {
    for (const [key, entry] of before) {
      if (entry) Object.defineProperty(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
}

test('a planted toJSON never runs and never changes a fingerprint', () => {
  let ran = 0;
  const toJSON = () => (ran++, 'planted');
  const got = planted(Object.prototype, { toJSON }, () => planted(Array.prototype, { toJSON },
    () => fingerprintSurfaceSnapshot(doc, schema)));
  assert.deepEqual(got, base);
  assert.equal(ran, 0);
});

test('Hash members replaced after load change nothing', () => {
  const HASH = Object.getPrototypeOf(createHash('sha256'));
  const got = planted(HASH, { update() { return this; }, digest: () => 'planted' },
    () => fingerprintSurfaceSnapshot(doc, schema));
  assert.deepEqual(got, base);
});

test('evidence, checkpoints and stamps the caller left out are never found on Object.prototype', () => {
  const sourceFingerprint = base.sourceFingerprint, artifactFingerprint = 'sha256:' + 'a'.repeat(64);
  const checkpoint = { sourceFingerprint, artifactFingerprint, parity: { surface: 'web', ok: true }, fields: [] };
  const taste = { ok: false };
  const bare = { schema };
  const empty = { schema, evidence: { web: {}, email: {}, tui: {} } };
  const clean = [buildSurfaceManifest(doc, bare), buildSurfaceManifest(doc, empty), buildSurfaceManifest(doc)];
  const got = planted(Object.prototype, { evidence: { web: { checkpoint } }, checkpoint, taste },
    () => [buildSurfaceManifest(doc, bare), buildSurfaceManifest(doc, empty), buildSurfaceManifest(doc)]);
  assert.deepEqual(got, clean);
  assert.deepEqual(clean[0].surfaces.web.blockers, ['artifact-missing']);
  assert.equal(clean[1].surfaces.email.stage2.status, 'pending');
});
