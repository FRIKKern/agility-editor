// The Web snapshot reads its section and metrics as own data, once per call, on built-ins taken at load: getters,
// planted prototype keys, lying lists, proxies, cycles, shared chains and deep nests change no box or stop the call.
import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DEPTH, MAX_STEPS, newReads, readArguments, WebSnapshotReadError } from './web-snapshot-read.js';
import { buildWebSnapshot } from './web-snapshot.js';

/** @typedef {Parameters<typeof buildWebSnapshot>[0]} Section */
/** @typedef {Parameters<typeof buildWebSnapshot>[1]} Metrics */

/** @param {unknown} s @param {unknown} [metrics] */
const snap = (s, metrics) => buildWebSnapshot(/** @type {Section} */ (s), /** @type {Metrics} */ (metrics));

/** @param {Record<string, unknown>} [extra] */
function section(extra = {}) {
  return {
    id: 'story', type: 'section',
    blocks: [{ id: 'hero', type: 'heading', level: 1, heading: 'Headline', ...extra }, { id: 'body', type: 'text' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.s', gap: 'token:gap.s' }, relations: [{ rel: 'lead', block: 'hero' }],
      frames: { wide: { cols: 4, ref: true, places: { hero: { area: [1, 1, 2, 5] }, body: { area: [2, 1, 3, 3] } } },
        compact: { cols: 2 } },
    },
  };
}
const plain = () => snap(section());

/** Plants getters on `proto`, counting runs, runs `body`, and removes them again.
 * @param {object} proto @param {(string | number)[]} keys @param {(key: string | number) => unknown} value
 * @param {(runs: (string | number)[]) => void} body */
function planted(proto, keys, value, body) {
  /** @type {(string | number)[]} */ const runs = [];
  const length = Reflect.getOwnPropertyDescriptor(proto, 'length');
  for (const key of keys) {
    Object.defineProperty(proto, key, { configurable: true, get() { runs.push(key); return value(key); } });
  }
  try {
    body(runs);
  } finally {
    for (const key of keys) Reflect.deleteProperty(proto, key);
    // An index on Array.prototype grows its length; deleting the index does not shrink it back.
    if (length) Reflect.defineProperty(proto, 'length', length);
  }
}

test('getters on the section and the metrics never run', () => {
  let ran = 0;
  const s = section();
  Object.defineProperty(s.blocks[1], 'boundFieldRefs', { enumerable: true, get() { ran += 1; return ['title']; } });
  const metrics = Object.defineProperty({}, 'wide', { enumerable: true, get() { ran += 1; return { width: 100 }; } });
  const shot = snap(s, metrics);
  assert.equal(ran, 0);
  assert.deepEqual(shot, plain());
});

test('Object.prototype and Array.prototype keys supply no binding, size or block', () => {
  planted(Object.prototype, ['binding', 'width', 'wide'], (key) => key === 'binding' ? { field: 'title' }
    : key === 'width' ? 100 : { width: 200 }, (runs) => {
    const shot = snap(section());
    assert.deepEqual(runs, []);
    assert.equal(shot.frames.wide.width, 1280);
    assert.deepEqual(shot.frames.wide.blocks[0].boundFieldRefs, []);
  });
  assert.deepEqual(snap(section()), plain());
  planted(Array.prototype, [1], () => ({ id: 'ghost', type: 'text' }), (runs) => {
    const s = section();
    s.blocks = [s.blocks[0], , s.blocks[1]]; // eslint-disable-line no-sparse-arrays
    assert.throws(() => snap(s), /expected a section with an id and a list of named blocks/);
    assert.deepEqual(runs, []);
  });
});

test('each object is read once per call, across both arguments, and never through get', () => {
  const counts = { ownKeys: 0, describe: 0, get: 0 };
  const proxy = (/** @type {object} */ target) => new Proxy(target, {
    ownKeys(t) { counts.ownKeys += 1; return Reflect.ownKeys(t); },
    getOwnPropertyDescriptor(t, k) { counts.describe += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
    get(t, k, r) { counts.get += 1; return Reflect.get(t, k, r); },
  });
  const grid = proxy({ row: 'token:row.s', gap: 'token:gap.s' }), s = section();
  s.layout.grid = /** @type {typeof s.layout.grid} */ (grid);
  const shot = snap(s, { wide: grid, sheet: grid });
  assert.deepEqual(counts, { ownKeys: 1, describe: 2, get: 0 });
  assert.deepEqual(shot, plain());
  snap(s, { wide: grid });
  assert.deepEqual(counts, { ownKeys: 2, describe: 4, get: 0 });
});

test('a revoked or throwing proxy reads as no object and throws nothing of its own', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => snap(proxy), (e) => e instanceof TypeError && /list of named blocks/.test(e.message));
  const boom = new Proxy({}, { ownKeys() { throw new Error('trap'); } });
  assert.throws(() => snap(section(), { wide: boom }), /expected metrics as a record of views/);
  assert.throws(() => snap(section(), 5), /expected metrics as a record of views/);
  const s = section();
  s.blocks.push(/** @type {never} */ ('note'));
  assert.throws(() => snap(s), /list of named blocks/);
});

test('a list with an accessor, a Symbol key or a lying length is no list', () => {
  const sym = section();
  Object.defineProperty(sym.blocks, Symbol('extra'), { value: 1 });
  assert.throws(() => snap(sym), /list of named blocks/);
  const named = section();
  Object.defineProperty(named.blocks, 'extra', { value: 1 });
  assert.throws(() => snap(named), /list of named blocks/);
  let ran = 0;
  const getter = section();
  Object.defineProperty(getter.blocks, 1, { get() { ran += 1; return { id: 'body', type: 'text' }; } });
  assert.throws(() => snap(getter), /list of named blocks/);
  assert.equal(ran, 0);
});

test('a cycle is cut, and the copy keeps the caller and the snapshot apart', () => {
  const s = section();
  const hero = /** @type {Record<string, unknown>} */ (s.blocks[0]);
  hero.self = hero;
  assert.deepEqual(snap(s), plain());
  const widths = [100, 100, 100, 100], metrics = { wide: { width: 400, columnGap: 0, columnWidths: widths } };
  const shot = snap(section(), metrics);
  assert.equal(shot.frames.wide.blocks[0].box.width, 400);
  widths[0] = 1;
  assert.equal(shot.frames.wide.blocks[0].box.width, 400);
  shot.frames.wide.blocks[0].area[0] = 9;
  assert.deepEqual(snap(section(), metrics).frames.wide.blocks[0].area, [1, 1, 2, 5]);
});

/** A chain where each level points twice at the next, so its paths double per level. @param {number} levels */
function chain(levels) {
  /** @type {Record<string, unknown>} */ let node = { leaf: 1 };
  for (let i = 0; i < levels; i += 1) node = { a: node, b: node };
  return node;
}

test('a shared chain counts once per path and stops the call past MAX_STEPS', () => {
  assert.throws(() => snap(section({ extra: chain(18) })), (e) => e instanceof WebSnapshotReadError
    && e.finding.code === 'read-steps' && e.finding.path === 'section' && e.message.includes(`${MAX_STEPS}`));
  assert.throws(() => snap(section(), { wide: chain(18) }), (e) => e instanceof WebSnapshotReadError
    && e.finding.path === 'metrics');
  // Each call starts with a fresh budget: two calls just under it both succeed.
  const big = chain(12);
  assert.deepEqual(snap(section({ extra: big })), plain());
  assert.deepEqual(snap(section({ extra: big })), plain());
});

test('own keys count before they are described, Symbol keys included', () => {
  /** @type {Record<symbol, number>} */ const many = {};
  for (let i = 0; i <= MAX_STEPS; i += 1) many[Symbol(`k${i}`)] = i;
  let described = 0;
  const watched = new Proxy(many, {
    getOwnPropertyDescriptor(t, k) { described += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  assert.throws(() => snap(section({ extra: watched })), (e) => e instanceof WebSnapshotReadError
    && e.finding.code === 'read-steps');
  assert.ok(described < MAX_STEPS, `described ${described} keys`);
});

test('a nest past MAX_DEPTH stops the call', () => {
  /** @type {unknown} */ let deep = 1;
  for (let i = 0; i < MAX_DEPTH + 2; i += 1) deep = { deep };
  assert.throws(() => snap(section({ extra: deep })), (e) => e instanceof WebSnapshotReadError
    && e.finding.code === 'read-depth' && e.finding.path === 'section');
});

// The models web-snapshot.js hands the copy to read it with their own built-ins; these are the reader's alone.
test('swapped WeakMap and WeakSet members change nothing', () => {
  const swaps = /** @type {[object, string][]} */ ([[WeakMap.prototype, 'get'], [WeakMap.prototype, 'has'],
    [WeakMap.prototype, 'set'], [WeakSet.prototype, 'has'], [WeakSet.prototype, 'add'],
    [WeakSet.prototype, 'delete']]);
  const saved = swaps.map(([owner, key]) => Reflect.getOwnPropertyDescriptor(owner, key));
  const expected = plain();
  for (const [owner, key] of swaps) Reflect.defineProperty(owner, key, { configurable: true, writable: true,
    value() { throw new Error(`swapped ${key}`); } });
  /** @type {unknown} */ let shot;
  try {
    shot = snap(section());
  } finally {
    swaps.forEach(([owner, key], i) =>
      Reflect.defineProperty(owner, key, /** @type {PropertyDescriptor} */ (saved[i])));
  }
  assert.deepEqual(shot, expected);
});

test('a list whose keys outnumber its length is refused before any item is described', () => {
  /** @type {(string | symbol)[]} */ const described = [];
  const lying = new Proxy([], {
    ownKeys() { return ['0', 'length']; },
    getOwnPropertyDescriptor(t, k) {
      described.push(k);
      return k === '0' ? { value: { id: 'ghost', type: 'text' }, writable: true, enumerable: true,
        configurable: true } : Reflect.getOwnPropertyDescriptor(t, k);
    },
  });
  const s = section();
  s.blocks = /** @type {typeof s.blocks} */ (lying);
  assert.throws(() => snap(s), /list of named blocks/);
  assert.deepEqual(described, ['length']);
});

test('a list counts all its keys before a Symbol key refuses it', () => {
  /** @type {(string | symbol)[]} */ const keys = [Symbol('first')];
  for (let i = 0; i <= MAX_STEPS; i += 1) keys.push(`${i}`);
  keys.push('length');
  let described = 0;
  const wide = new Proxy([], {
    ownKeys() { return keys; },
    getOwnPropertyDescriptor(t, k) { described += 1; return Reflect.getOwnPropertyDescriptor(t, k); },
  });
  assert.throws(() => snap(section({ extra: wide })), (e) => e instanceof WebSnapshotReadError
    && e.finding.code === 'read-steps' && e.finding.path === 'section');
  assert.equal(described, 0);
});

test("a trap that throws another call's stop token reads as no object and stops nothing", () => {
  const other = newReads(), reads = newReads();
  assert.notEqual(other.token, reads.token);
  const trap = new Proxy({}, { ownKeys() { throw other.token; } });
  const own = readArguments({ id: 'story', blocks: [], extra: trap }, { wide: trap }, reads);
  const ownSection = /** @type {Record<string, unknown>} */ (own.section);
  assert.equal(ownSection.extra, null);
  assert.deepEqual(own.metrics, { __proto__: null, wide: null });
  assert.equal(reads.stop, null);
  assert.equal(other.stop, null);
});
