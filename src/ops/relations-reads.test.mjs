// Relations read their section, frame and options as own data, once per call, on built-ins taken at load: getters,
// planted prototype keys, lying lists, proxies, cycles, shared chains and swapped built-ins change no box or op.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_STEPS, RelationsReadError } from './relations-read.js';
import { planRelationRepair, suggestRelations } from './relations.js';

/** @typedef {Parameters<typeof planRelationRepair>[0]} Section */
/** @typedef {Parameters<typeof planRelationRepair>[2]} Options */

/** @param {unknown} s @param {unknown} frame @param {unknown} [options] */
const repair = (s, frame, options) => planRelationRepair(/** @type {Section} */ (s), /** @type {string} */ (frame),
  /** @type {Options} */ (options));
/** @param {unknown} s @param {unknown} frame @param {unknown} [options] */
const suggest = (s, frame, options) => suggestRelations(/** @type {Section} */ (s), /** @type {string} */ (frame),
  /** @type {Options} */ (options));

const align = (/** @type {string} */ edge, /** @type {string[]} */ ...blocks) => ({ rel: 'align', edge, blocks });
const places = () => ({ a: { area: [1, 1, 3, 3] }, b: { area: [3, 4, 5, 6] }, c: { area: [3, 7, 6, 9] } });
/** @param {Record<string, unknown> | undefined} wide @param {unknown[] | undefined} relations */
function section(wide = places(), relations = [align('top', 'a', 'b', 'c')]) {
  /** @type {Record<string, unknown>} */
  const layout = { mode: 'place', frames: { wide: { cols: 8, ref: true, places: wide }, compact: { cols: 6 } } };
  if (relations) layout.relations = relations;
  return { type: 'section', id: 's1', blocks: [{ type: 'text', id: 'a' }, { type: 'text', id: 'b' },
    { type: 'text', id: 'c' }], layout };
}
const OP = { op: 'place', section: 's1', frame: 'wide', id: 'a', area: [3, 1, 5, 3] };
const derived = () => ({ a: { area: [1, 1, 3, 3] }, b: { area: [3, 3, 5, 5], z: 1 }, c: { area: [5, 5, 6, 7] } });

test('revoked and throwing proxies read as no object and never throw', () => {
  const { proxy: revoked, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new TypeError('trap'); }, get() { throw new TypeError('trap'); },
    getOwnPropertyDescriptor() { throw new TypeError('trap'); } });
  for (const bad of [revoked, throwing]) {
    assert.deepEqual(repair(bad, 'wide', bad), []);
    assert.deepEqual(suggest(bad, bad, bad), []);
    assert.deepEqual(repair(section(undefined, [bad]), 'wide'), []);
    assert.deepEqual(repair(section(), bad), []);
    const s = section();
    s.layout.relations = bad;
    assert.deepEqual(repair(s, 'wide'), []);
    assert.deepEqual(repair(section(places()), 'compact', { derived: bad }), []);
  }
});

test('a list counts only when it holds exactly its own data indexes and length', () => {
  const extra = Object.assign([1, 1, 3, 3], { x: 1 });
  const symbol = Object.assign([1, 1, 3, 3], { [Symbol('s')]: 1 });
  const accessor = Object.defineProperty([1, 1, 3, 0], 3, { get: () => 3, enumerable: true });
  for (const area of [extra, symbol, accessor]) {
    const p = places();
    p.a.area = /** @type {number[]} */ (area);
    assert.deepEqual(repair(section(p), 'wide'), [], 'a lying area places nothing');
  }
  const relations = Object.assign([align('top', 'a', 'b', 'c')], { [Symbol('s')]: 1 });
  assert.deepEqual(repair(section(places(), relations), 'wide'), []);
  const named = section(places());
  named.layout.frames = { length: { cols: 8, places: places() } };
  assert.deepEqual(repair(named, 'length'), [{ ...OP, frame: 'length' }], 'a record keeps its own length key');
});

test('an edge that is no string is no relation, and its toString never runs', () => {
  let ran = 0;
  const edge = { toString() { ran += 1; throw new TypeError('toString'); } };
  assert.deepEqual(repair(section(places(), [{ rel: 'align', edge, blocks: ['a', 'b'] }]), 'wide'), []);
  assert.equal(ran, 0);
});

test('a cycle in derived copies as null, and a shared object copies on each path', () => {
  /** @type {Record<string, Record<string, unknown>>} */ const d = derived(), meta = { tone: 'calm' };
  d.a.back = d;
  d.b.meta = meta;
  d.c.meta = meta;
  const [first] = repair(section(places()), 'compact', { derived: d });
  const out = /** @type {Record<string, { back?: unknown, meta?: unknown }>} */ (first.derived);
  assert.equal(out.a.back, null);
  assert.deepEqual(out.b.meta, meta);
  assert.deepEqual(out.c.meta, meta);
  assert.notEqual(out.b.meta, out.c.meta);
  assert.equal(Object.getPrototypeOf(out), Object.prototype);
});

test('a chain of shared objects past the step cap stops with a RelationsReadError', () => {
  /** @type {Record<string, unknown>} */ let node = { leaf: 1 };
  for (let i = 0; i < 24; i++) node = { l: node, r: node };
  const d = { ...derived(), x: node }, s = section(places());
  assert.equal(suggest(s, 'compact', { derived: d }).length > 0, true, 'a read that visits little is in budget');
  assert.throws(() => repair(s, 'compact', { derived: d }), (error) => error instanceof RelationsReadError
    && error.finding.code === 'read-steps' && error.finding.path === 'options'
    && error.message === `options takes more than ${MAX_STEPS} reads`);
});
