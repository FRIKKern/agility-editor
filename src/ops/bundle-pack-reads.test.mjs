// What bundle-pack.js reads from its caller: each object once per call, as own data, through built-ins taken at
// load. Getters never run, planted prototype members supply nothing, a hidden or symbol key is described and its
// value visited before it is refused, and a callable proxy is refused before a trap fires.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffTier1Bundles, packTier1Bundle as packWith, verifyTier1Bundle } from './bundle-pack.js';

/** The packer, taking whatever caller value a test hands it. @param {unknown} section @param {unknown} [options] */
const packTier1Bundle = (section, options) => packWith(section, /** @type {import('./bundle-pack.js').Options} */ (
  options));

const schema = { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] };
const section = () => ({ type: 'section', id: 's', _rev: 'rev-1', fields: { title: 'Hello' },
  blocks: [{ type: 'heading', id: 'h', binding: { field: 'title', fallback: 'Draft' } }] });
const refs = () => [{ blockId: 'h', field: 'title' }];
const artifact = (surface, payload) => ({ payload, fields: refs(), parity: { surface, ok: true, issues: [] } });
const options = () => ({ schema, surfaces: { web: { checkpoint: artifact('web', '<h2>Hello</h2>') },
  email: { checkpoint: artifact('email', '<table></table>') }, tui: { checkpoint: artifact('tui', 'Hello') } } });

/** A proxy over `target` that counts each trap by name and key. @param {object} target
 * @param {Record<string, number>} counts @param {string} name */
function counted(target, counts, name) {
  const bump = (/** @type {string} */ key) => { counts[`${name}:${key}`] = (counts[`${name}:${key}`] ?? 0) + 1; };
  return new Proxy(target, {
    getPrototypeOf: (t) => { bump('proto'); return Reflect.getPrototypeOf(t); },
    ownKeys: (t) => { bump('keys'); return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor: (t, key) => { bump(String(key)); return Reflect.getOwnPropertyDescriptor(t, key); },
    get: (t, key) => { bump(`get ${String(key)}`); return Reflect.get(t, key); },
  });
}

test('reads each object once per call and copies a shared subtree afresh for each member', () => {
  /** @type {Record<string, number>} */ const counts = {};
  const shared = counted(artifact('email', '<table></table>'), counts, 'shared');
  const opts = options();
  opts.surfaces.email = { checkpoint: shared, candidate: shared };
  const data = packTier1Bundle(counted(section(), counts, 'section'), counted(opts, counts, 'options'));
  for (const key in counts) assert.equal(counts[key], 1, key);
  assert.equal(Object.keys(counts).some((key) => key.includes(':get ')), false);
  assert.notEqual(data.surfaces.email.checkpoint, data.surfaces.email.candidate);
  assert.deepEqual(data.surfaces.email.checkpoint, data.surfaces.email.candidate);
  assert.equal(verifyTier1Bundle(data).ok, true);
});

test('never runs a getter, enumerable, hidden or symbol-keyed, and refuses it', () => {
  let ran = 0;
  const get = () => { ran++; return 'x'; };
  const plain = Object.defineProperty(section(), 'title', { get, enumerable: true });
  const hidden = Object.defineProperty(section(), 'title', { get, enumerable: false });
  const symbol = Object.defineProperty(section(), Symbol('s'), { get, enumerable: true });
  for (const value of [plain, hidden, symbol]) {
    assert.throws(() => packTier1Bundle(value, options()), /section expected enumerable data properties/);
    assert.equal(verifyTier1Bundle({ ...packTier1Bundle(section(), options()), source: value }).ok, false);
    assert.throws(() => diffTier1Bundles(value, value), TypeError);
  }
  assert.equal(ran, 0);
});

test('visits the value behind a hidden or symbol key before refusing it, so a cycle or trap there is found', () => {
  const loop = section();
  Object.defineProperty(loop, 'hidden', { value: loop, enumerable: false });
  assert.throws(() => packTier1Bundle(loop, options()), /section\.hidden expected acyclic JSON data/);
  const ring = section(), mark = Symbol('ring');
  Object.defineProperty(ring, mark, { value: ring, enumerable: true });
  assert.throws(() => packTier1Bundle(ring, options()), /section\.<symbol> expected acyclic JSON data/);
  /** @type {Record<string, number>} */ const counts = {};
  const behind = section();
  Object.defineProperty(behind, Symbol('s'), { value: counted({ a: 1 }, counts, 'behind'), enumerable: false });
  assert.throws(() => packTier1Bundle(behind, options()), /section expected string keys/);
  assert.equal(counts['behind:keys'], 1);
  const quiet = Object.defineProperty(section(), 'note', { value: 'hidden', enumerable: false });
  assert.throws(() => packTier1Bundle(quiet, options()), /section expected enumerable data properties/);
});

test('refuses a function or callable proxy before a trap fires', () => {
  let traps = 0;
  const handler = new Proxy({}, { get: () => { traps++; return () => { throw new Error('trap'); }; } });
  for (const fn of [() => 1, new Proxy(function hostile() {}, handler)]) {
    const opts = { ...options(), surfaces: fn };
    assert.throws(() => packTier1Bundle(section(), opts), /options\.surfaces expected acyclic JSON data/);
    assert.throws(() => packTier1Bundle(fn), /section expected acyclic JSON data/);
    assert.equal(verifyTier1Bundle(fn).reasons.includes('bundle-data'), true);
    assert.throws(() => diffTier1Bundles(fn, fn), /baseBundle expected acyclic JSON data/);
  }
  assert.equal(traps, 0);
});

test('refuses a lying, sparse or keyed list before an item is described', () => {
  /** @type {Record<string, number>} */ const counts = {};
  const lying = new Proxy(['h'], {
    getOwnPropertyDescriptor: (t, key) => {
      counts[String(key)] = (counts[String(key)] ?? 0) + 1;
      return key === 'length' ? { value: 5, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  const keyed = Object.assign(['a'], { extra: 1 });
  const symbolic = Object.assign(['a'], { [Symbol('s')]: 1 });
  // eslint-disable-next-line no-sparse-arrays
  for (const list of [lying, [, 'a'], keyed, symbolic]) {
    assert.throws(() => packTier1Bundle({ ...section(), blocks: list }), /section\.blocks expected a dense list/);
  }
  assert.equal(counts['0'], undefined);
  let ran = 0;
  const item = Object.defineProperty(['a'], 0, { get: () => { ran++; return 'a'; }, enumerable: true });
  assert.throws(() => packTier1Bundle({ ...section(), list: item }), /section\.list expected enumerable data/);
  assert.equal(ran, 0);
});

test('refuses a throwing or revoked proxy as data, and keeps a value read before its proxy was revoked', () => {
  const thrown = new Error('trap');
  for (const trap of ['getPrototypeOf', 'ownKeys', 'getOwnPropertyDescriptor']) {
    const hostile = new Proxy({ a: 1 }, { [trap]: () => { throw thrown; } });
    assert.throws(() => packTier1Bundle({ ...section(), hostile }), (error) => error !== thrown
      && error instanceof TypeError && /cannot be read as JSON data/.test(error.message));
  }
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.equal(verifyTier1Bundle(proxy).reasons.includes('bundle-data'), true);
  const target = artifact('email', '<table></table>'), keys = Reflect.ownKeys(target);
  let described = 0;
  const once = Proxy.revocable(target, {
    getOwnPropertyDescriptor: (t, key) => {
      const own = Reflect.getOwnPropertyDescriptor(t, key);
      if (++described === keys.length) once.revoke();
      return own;
    },
  });
  const opts = options();
  opts.surfaces.email = { checkpoint: once.proxy, candidate: once.proxy };
  const data = packTier1Bundle(section(), opts);
  assert.deepEqual(data.surfaces.email.candidate, target);
});

test('planted prototype members supply nothing and built-ins replaced after load change nothing', () => {
  const clean = packTier1Bundle(section(), options());
  let ran = 0;
  // verifyTier1Bundle hands the copied section to planSurfaceBuild, a module of its own, so only keys this module
  // reads are planted here.
  const planted = ['_rev', 'schema', 'values', 'revision', 'candidate', 'digest', 'web', 'stage', 'payload'];
  for (const key of planted) {
    Object.defineProperty(Object.prototype, key, { get: () => { ran++; return 'planted'; }, configurable: true });
  }
  Object.defineProperty(Array.prototype, 'fields', { get: () => { ran++; return []; }, configurable: true });
  let packed, verified, diffed;
  try {
    packed = packTier1Bundle(section(), options());
    verified = verifyTier1Bundle(packed);
    diffed = diffTier1Bundles(packed, clean);
  } finally {
    for (const key of planted) Reflect.deleteProperty(Object.prototype, key);
    Reflect.deleteProperty(Array.prototype, 'fields');
  }
  assert.equal(ran, 0);
  assert.deepEqual(packed, clean);
  assert.equal(verified.ok, true);
  assert.equal(diffed.digestChanged, false);
  // What this module once called live. binding.js and surface-plan.js, which get copies, keep guards of their own,
  // so the section binds through intent refs alone and the bundle is verified with built-ins restored.
  const quiet = { ...section(), blocks: [{ type: 'heading', id: 'h', intent: { boundFieldRefs: ['title'] } }] };
  const calm = packTier1Bundle(quiet, options()), calmDiff = diffTier1Bundles(calm, clean);
  /** @type {[object, PropertyKey][]} */
  const swaps = [[Array.prototype, 'map'], [Array.prototype, 'filter'], [Array.prototype, 'flatMap'],
    [Array.prototype, 'forEach'], [Array.prototype, 'join'], [Array.prototype, 'sort'], [Object, 'entries'],
    [Object, 'fromEntries'], [Object, 'keys'], [JSON, 'stringify'], [JSON, 'parse'], [Array, 'from'],
    [String.prototype, 'padStart'], [String.prototype, 'trim'], [Number.prototype, 'toString'],
    [TextEncoder.prototype, 'encode'], [DataView.prototype, 'getUint32'], [Map.prototype, 'get'],
    [Set.prototype, 'add'], [Array.prototype, Symbol.iterator]];
  const saved = swaps.map(([owner, key]) => Reflect.get(owner, key));
  const broken = () => { throw new Error('replaced'); };
  try {
    for (let i = 0; i < swaps.length; i++) Reflect.set(swaps[i][0], swaps[i][1], broken);
    packed = packTier1Bundle({ ...quiet }, options());
    diffed = diffTier1Bundles(packed, clean);
  } finally {
    for (let i = 0; i < swaps.length; i++) Reflect.set(swaps[i][0], swaps[i][1], saved[i]);
  }
  assert.deepEqual(packed, calm);
  assert.deepEqual(diffed, calmDiff);
  assert.equal(verifyTier1Bundle(packed).ok, true);
});

test('defines its output, so a planted Object.prototype setter never runs', () => {
  let ran = 0;
  const keys = ['surface', 'version', 'stage', 'blockId'];
  for (const key of keys) {
    Object.defineProperty(Object.prototype, key, { set: () => { ran++; }, configurable: true });
  }
  let packed;
  try {
    packed = packTier1Bundle(section(), options());
    verifyTier1Bundle(packed);
  } finally {
    for (const key of keys) Reflect.deleteProperty(Object.prototype, key);
  }
  assert.equal(ran, 0);
  assert.deepEqual(packed, packTier1Bundle(section(), options()));
});
