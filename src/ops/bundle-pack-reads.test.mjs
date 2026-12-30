// What bundle-pack.js reads from its caller: each object once per call, as own data, through built-ins taken at
// load. Getters never run, planted prototype members supply nothing, a hidden or symbol key is described and its
// value visited before it is refused, and a callable proxy is refused before a trap fires.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packTier1Bundle as packWith, verifyTier1Bundle } from './bundle-pack.js';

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
