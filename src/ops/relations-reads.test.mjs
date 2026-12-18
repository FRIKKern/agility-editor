// Relations read their section, frame and options as own data, once per call, on built-ins taken at load: getters,
// planted prototype keys, lying lists, proxies, cycles, shared chains and swapped built-ins change no box or op.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_STEPS, RelationsReadError } from './relations-read.js';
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

/** Plants getters (or setters) on `proto`, counting runs, runs `body`, and removes them again.
 * @param {object} proto @param {(string | number)[]} keys @param {(key: string | number) => unknown} value
 * @param {(runs: (string | number)[]) => void} body @param {boolean} [setter] */
function planted(proto, keys, value, body, setter = false) {
  /** @type {(string | number)[]} */ const runs = [];
  const length = Reflect.getOwnPropertyDescriptor(proto, 'length');
  for (const key of keys) {
    Object.defineProperty(proto, key, setter ? { configurable: true, set() { runs.push(key); } }
      : { configurable: true, get() { runs.push(key); return value(key); } });
  }
  try {
    body(runs);
  } finally {
    for (const key of keys) Reflect.deleteProperty(proto, key);
    // An index on Array.prototype grows its length; deleting the index does not shrink it back.
    if (length) Reflect.defineProperty(proto, 'length', length);
  }
}

test('getters on the section, frame and options never run', () => {
  let ran = 0;
  const s = section(undefined, undefined), trap = { enumerable: true, configurable: true,
    get() { ran += 1; return [align('top', 'a', 'b', 'c')]; } };
  Object.defineProperty(s.layout, 'relations', trap);
  assert.deepEqual(repair(s, 'wide'), []);
  const options = Object.defineProperty({}, 'derived', { ...trap, get() { ran += 1; return derived(); } });
  assert.deepEqual(suggest(section(), 'compact', options), []);
  assert.equal(ran, 0);
});

test('keys planted on Object.prototype are never read', () => {
  const s = section(undefined, undefined);
  const layout = /** @type {{ frames: { wide: { places?: unknown } } }} */ (/** @type {unknown} */ (s.layout));
  delete layout.frames.wide.places;
  /** @type {unknown[]} */ let found = [], runs = [];
  const KEYS = ['relations', 'derived', 'places', 'layout', 'frames', 'blocks', 'area', 'cols', 'rel', 'edge', 'id'];
  planted(Object.prototype, KEYS, (key) => key === 'relations' ? [align('top', 'a', 'b', 'c')]
    : key === 'places' || key === 'derived' ? places() : undefined, (r) => {
    found = [repair(s, 'wide', {}), suggest(s, 'wide', {})];
    runs = [...r];
  });
  assert.deepEqual(found, [[], []]);
  assert.deepEqual(runs, []);
});

test('setters planted on Object.prototype and Array.prototype never run, and every op keeps its keys', () => {
  const s = section(places()), want = repair(s, 'compact', { derived: derived() });
  assert.equal(want.length, 2);
  /** @type {unknown} */ let got;
  /** @type {unknown[]} */ let runs = [];
  planted(Object.prototype, ['derived', 'area', 'blocks'], () => undefined, (objectRuns) => {
    planted(Array.prototype, [0, 1, 2, 3, 4, 5, 6, 7], () => undefined, (arrayRuns) => {
      got = [repair(s, 'compact', { derived: derived() }), suggest(s, 'wide')];
      runs = [...objectRuns, ...arrayRuns];
    }, true);
  }, true);
  assert.deepEqual(runs, []);
  assert.deepEqual(got, [want, suggest(s, 'wide')]);
});

test('replaced Array, Map and Set members and a replaced structuredClone decide nothing', () => {
  const s = section(places()), want = [repair(s, 'wide'), repair(s, 'compact', { derived: derived() }),
    suggest(section(places(), []), 'wide')];
  /** @type {[object, (string | symbol)[]][]} */
  const swaps = [[Array.prototype, ['push', 'map', 'flatMap', 'sort', 'toSorted', 'some', 'every', 'includes',
    'concat', 'slice', 'find', 'fill', 'entries', Symbol.iterator]], [Map.prototype, ['get', 'set', 'has', 'values']],
  [Set.prototype, ['has', 'add', Symbol.iterator]], [globalThis, ['structuredClone']]];
  /** @type {[object, string | symbol, PropertyDescriptor][]} */ const saved = [];
  for (const [proto, keys] of swaps) {
    for (const key of keys) saved.push([proto, key, Object.getOwnPropertyDescriptor(proto, key)]);
  }
  const value = () => { throw new Error('swapped'); }, n = saved.length;
  /** @type {unknown} */ let got;
  // Indexed loops only: destructuring would call the swapped iterator.
  try {
    for (let i = 0; i < n; i++) Reflect.defineProperty(saved[i][0], saved[i][1], { configurable: true, value });
    got = [repair(s, 'wide'), repair(s, 'compact', { derived: derived() }), suggest(section(places(), []), 'wide')];
  } finally {
    for (let i = 0; i < n; i++) Reflect.defineProperty(saved[i][0], saved[i][1], saved[i][2]);
  }
  assert.deepEqual(got, want);
});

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

test('each object is listed once and each key described once, with no get, across all arguments', () => {
  /** @type {Map<object, number>} */ const lists = new Map();
  /** @type {Map<string, number>} */ const describes = new Map();
  let gets = 0, ids = 0;
  /** @type {WeakMap<object, object>} */ const proxies = new WeakMap();
  /** @param {unknown} value @returns {unknown} */
  const wrap = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (proxies.has(value)) return proxies.get(value);
    const id = ids++, proxy = new Proxy(value, {
      ownKeys(t) { lists.set(t, (lists.get(t) ?? 0) + 1); return Reflect.ownKeys(t); },
      getOwnPropertyDescriptor(t, k) {
        const key = `${id}:${String(k)}`;
        describes.set(key, (describes.get(key) ?? 0) + 1);
        const entry = Reflect.getOwnPropertyDescriptor(t, k);
        return entry && 'value' in entry && entry.configurable ? { ...entry, value: wrap(entry.value) } : entry;
      },
      get(t, k, r) { gets += 1; return Reflect.get(t, k, r); },
    });
    proxies.set(value, proxy);
    return proxy;
  };
  const s = section(places()), want = repair(s, 'compact', { derived: derived() });
  const shared = derived(), p = wrap(s);
  const frames = /** @type {{ layout: { frames: { wide: unknown } } }} */ (/** @type {unknown} */ (s)).layout.frames;
  const got = repair(p, 'compact', wrap({ derived: shared }));
  const byFrame = repair(p, wrap(frames.wide));
  const gotGets = gets;
  assert.deepEqual(got, want);
  assert.deepEqual(byFrame, [OP]);
  assert.equal(gotGets, 0);
  for (const [, n] of lists) assert.ok(n <= 2, 'listed once per call (two calls)');
  for (const [, n] of describes) assert.ok(n <= 2, 'described once per call (two calls)');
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

test('a chain deeper than MAX_DEPTH stops with a RelationsReadError', () => {
  /** @type {Record<string, unknown>} */ let node = { leaf: 1 };
  for (let i = 0; i < MAX_DEPTH + 4; i++) node = { next: node };
  assert.throws(() => repair(section(places()), 'compact', { derived: { ...derived(), x: node } }),
    (error) => error instanceof RelationsReadError && error.finding.code === 'read-depth'
      && error.finding.path === 'options');
});

test('no planted key or index is left behind', () => {
  assert.equal(Array.prototype.length, 0);
  assert.deepEqual(Reflect.ownKeys(Array.prototype).filter((k) => typeof k === 'string' && /^\d+$/.test(k)), []);
  for (const key of ['relations', 'derived', 'places', 'area', 'blocks']) {
    assert.equal(Object.hasOwn(Object.prototype, key), false);
  }
});
