import assert from 'node:assert/strict';
import test from 'node:test';
import { DEPTH, STEPS } from './portable-envelope-read.js';
import { serializeEnvelope, validateEnvelope } from './portable-envelope.js';

// One own-data read per object per call: no getter, prototype member, lying list, trap or swapped built-in decides a
// finding or the text, and data past the budget or depth is a finding of ours.

/** Hostile input, typed as what the module is handed. @template T @param {unknown} value @returns {T} */
const as = (value) => /** @type {T} */ (value);

const block = () => ({ type: 'paragraph', id: 'p', text: 'Hi' });
const docOf = (blocks = [block()]) => ({ type: 'page', blocks });
/** @param {unknown} [doc] */
const envelopeOf = (doc = docOf()) => ({ version: 1, doc, schema: { type: 'page', fields: [{ name: 'title',
  type: 'string', title: 'Title' }] }, values: { title: 'Hello' }, surfaces: { web: {} } });
/** @param {unknown} doc @param {unknown} [opts] */
const serialize = (doc, opts) => serializeEnvelope(doc, as(opts));
const BARE = serializeEnvelope(docOf());
/** @param {string} path @param {RegExp} message */
const json = (path, message) => (/** @type {unknown[]} */ issues) => issues.length === 1
  && /** @type {{ code: string, path: string, message: string }} */ (issues[0]).code === 'envelope-json'
  && /** @type {{ path: string }} */ (issues[0]).path === path && message.test(/** @type {{ message: string }} */
    (issues[0]).message);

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
