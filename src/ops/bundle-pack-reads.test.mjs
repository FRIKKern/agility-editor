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
