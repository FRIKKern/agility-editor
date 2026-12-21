// The stored-section reader reads caller data once, as own data, with built-ins taken at load: no key planted on
// Object.prototype or Array.prototype is read or set, no replaced Array or Object member decides anything, an alias
// is read once, a lying list length is refused before any item is read, and a hostile proxy is a refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrateSection, readStoredSection, StoredSectionError } from './migrate-section.js';

/** @typedef {{ type: string, id: string, blocks: unknown[],
 *   layout: { mode: string, grid: unknown, frames: unknown, [key: string]: unknown } }} Stored */
/** A section as Barkpark stores it: bare grid tokens and no relation list. @returns {Stored} */
const stored = () => ({
  type: 'section', id: 'pond',
  blocks: [{ type: 'heading', id: 'pond-heading', text: 'Pond' }, { type: 'image', id: 'pond-image' }],
  layout: {
    mode: 'place', grid: { row: 'md', gap: 'sm' },
    frames: {
      wide: { cols: 12, ref: true, places: {
        'pond-heading': { area: [1, 1, 2, 7], z: 1 }, 'pond-image': { area: [1, 5, 4, 13], focal: [0.3, 0.6] } } },
      compact: { cols: 4 },
    },
  },
});

const PLANTED = ['blocks', 'layout', 'mode', 'grid', 'row', 'gap', 'relations', 'frames', 'id', 'type', 'error',
  'message', 'read', 'code', 'path', 'findings', 'copy', 'done', 'section', 'steps', 'from'];

/** Runs `fn` with a counting getter and setter at each PLANTED key of Object.prototype and at index 0 of
 * Array.prototype, and always takes them off again. @template T @param {() => T} fn */
function planted(fn) {
  const hits = [];
  const trap = (key) => ({
    configurable: true,
    get() { hits.push(`get ${key}`); return key === 'error' ? new TypeError('planted') : 'planted'; },
    set() { hits.push(`set ${key}`); },
  });
  try {
    for (const key of PLANTED) Object.defineProperty(Object.prototype, key, trap(key));
    Object.defineProperty(Array.prototype, '0', trap('0'));
    const result = fn();
    return { result, hits: [...hits] };
  } finally {
    for (const key of PLANTED) delete Object.prototype[key];
    delete Array.prototype[0];
    Array.prototype.length = 0;
    assert.equal(Array.prototype.length, 0);
    for (const key of PLANTED) assert.equal(Object.hasOwn(Object.prototype, key), false);
    assert.equal(Object.hasOwn(Array.prototype, '0'), false);
  }
}

/** The error `fn` throws, or undefined. */
function thrown(fn) {
  try {
    fn();
  } catch (error) {
    return error;
  }
}

test('keys planted on Object.prototype and Array.prototype are never read or set, and change no reading', () => {
  const expected = migrateSection(stored());
  const { result, hits } = planted(() => migrateSection(stored()));
  assert.deepEqual(hits, []);
  assert.deepEqual(result, expected);
  assert.equal(Object.hasOwn(result.section.layout, 'relations'), true);
  assert.deepEqual(result.steps, expected.steps);

  const loaded = planted(() => readStoredSection(stored()));
  assert.deepEqual(loaded.hits, []);
  assert.deepEqual(loaded.result, { section: expected.section });
});

test('a refusal under planted keys is still the refusal, with its own code, path and findings', () => {
  const bad = stored();
  bad.blocks[1] = { type: 'image' };
  const { result: error, hits } = planted(() => thrown(() => migrateSection(bad)));
  assert.deepEqual(hits, []);
  assert.ok(error instanceof StoredSectionError);
  assert.equal(Object.hasOwn(error, 'code'), true);
  assert.equal(error.code, 'block');
  assert.equal(error.path, 'section.blocks.1');
  assert.deepEqual(error.findings.map((f) => f.code), ['block']);
  const { result: fault, hits: faultHits } = planted(() => readStoredSection(bad));
  assert.deepEqual(faultHits, []);
  assert.deepEqual(Object.keys(fault), ['fault']);
  assert.match(fault.fault, /^section\.blocks\.1: /);
});

// The members this reader once called live. validateSection (place.js) takes its own, and is tested there.
test('replaced Array, Object, Reflect, String and WeakMap members decide nothing', () => {
  const expected = migrateSection(stored());
  /** @type {[object, string[]][]} */
  const swaps = [
    [Array.prototype, ['some', 'flatMap', 'push', 'pop', 'join', 'includes', 'sort']],
    [Object, ['fromEntries', 'hasOwn', 'getPrototypeOf']], [Reflect, ['ownKeys', 'apply', 'defineProperty']],
    [String.prototype, ['replace', 'slice']], [WeakMap.prototype, ['get', 'set', 'delete']],
  ];
  const saved = swaps.map(([owner, names]) => names.map((name) => Reflect.get(owner, name)));
  let result;
  // Indexed loops, no destructuring: a swapped iterator must not stop the swaps being put back.
  try {
    for (let i = 0; i < swaps.length; i++) for (let j = 0; j < swaps[i][1].length; j++) {
      const name = swaps[i][1][j];
      Reflect.set(swaps[i][0], name, () => { throw new Error(`replaced ${name}`); });
    }
    result = migrateSection(stored());
  } finally {
    for (let i = 0; i < swaps.length; i++) for (let j = 0; j < swaps[i][1].length; j++) {
      Reflect.set(swaps[i][0], swaps[i][1][j], saved[i][j]);
    }
  }
  assert.deepEqual(result, expected);
});

test('a swapped list iterator leaves a refusal whole: no destructuring or spread reads a list of ours', () => {
  const bad = stored();
  Object.defineProperty(bad.layout, 'constructor', { value: 1, enumerable: true, writable: true, configurable: true });
  bad.blocks[0] = { id: 'x' };
  const iterator = Array.prototype[Symbol.iterator];
  let error;
  try {
    Array.prototype[Symbol.iterator] = () => { throw new Error('replaced iterator'); };
    error = thrown(() => migrateSection(bad));
  } finally {
    Array.prototype[Symbol.iterator] = iterator;
  }
  assert.ok(error instanceof StoredSectionError);
  assert.equal(error.code, 'unsafe-key');
  assert.equal(error.path, 'section.layout.constructor');
  assert.deepEqual(error.findings.map((f) => `${f.code} ${f.path}`),
    ['unsafe-key layout.constructor', 'block blocks.0']);
});

test('an empty key keeps its own path segment, so a prototype key under it is named where it is', () => {
  const section = { ...stored(), '': { constructor: 1 } };
  const error = thrown(() => migrateSection(section));
  assert.ok(error instanceof StoredSectionError);
  assert.equal(error.path, 'section..constructor');
  const message = 'constructor is not allowed as a key';
  assert.deepEqual(error.findings, [{ code: 'unsafe-key', path: '.constructor', message }]);
});

test('a value given twice is read once and copied twice, sharing nothing', () => {
  const counts = { ownKeys: 0, describe: 0, get: 0 };
  const grid = new Proxy({ row: 'md', gap: 'sm' }, {
    ownKeys(target) { counts.ownKeys++; return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor(target, key) { counts.describe++; return Reflect.getOwnPropertyDescriptor(target, key); },
    get(target, key) { counts.get++; return Reflect.get(target, key); },
  });
  const section = stored();
  section.layout.grid = grid;
  section.layout.note = grid;
  const { section: read, steps } = migrateSection(section);
  const layout = Object.fromEntries(Object.entries(read.layout));
  assert.deepEqual(counts, { ownKeys: 1, describe: 2, get: 0 });
  assert.deepEqual(layout.grid, { row: 'token:row.m', gap: 'token:gap.s' });
  assert.deepEqual(layout.note, { row: 'md', gap: 'sm' });
  assert.notEqual(read.layout.grid, Object.getOwnPropertyDescriptor(read.layout, 'note')?.value);
  assert.deepEqual(steps.slice(0, 2), ['layout.grid.row: md -> token:row.m', 'layout.grid.gap: sm -> token:gap.s']);
});

test('a list is read by its own length descriptor, never by a get trap, and a lying length is refused at once', () => {
  let gets = 0, describes = 0;
  /** A list proxy whose keys and length are given. */
  const list = (keys, length) => new Proxy([], {
    ownKeys: () => [...keys, 'length'],
    getOwnPropertyDescriptor(target, key) {
      describes++;
      if (key === 'length') return { value: length, writable: true, enumerable: false, configurable: false };
      const value = { type: 'heading', id: `b${String(key)}` };
      return { value, writable: true, enumerable: true, configurable: true };
    },
    get() { gets++; return 2; },
  });
  for (const [keys, length] of [[[], 0xffffffff], [['0', '2'], 2], [['0', '1'], 1], [['0', 'x'], 2]]) {
    const section = stored();
    section.blocks = list(keys, length);
    describes = 0;
    const error = thrown(() => migrateSection(section));
    assert.ok(error instanceof StoredSectionError, `${keys} / ${length}`);
    assert.equal(error.message, 'section.blocks: expected a dense list');
    assert.equal(describes, 1);
  }
  const section = stored();
  section.blocks = list(['0', '1'], 2);
  assert.ok(thrown(() => migrateSection(section)) instanceof StoredSectionError);
  assert.equal(gets, 0);
});

test('a hostile proxy, a getter or a cycle is a refusal, never a raw TypeError, and runs no getter', () => {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const throwing = new Proxy({}, { ownKeys() { throw new RangeError('trap'); } });
  let ran = 0;
  const getter = stored();
  Object.defineProperty(getter.layout, 'grid', { enumerable: true, get() { ran++; return {}; } });
  const cycle = stored();
  cycle.layout.self = cycle.layout;
  const cases = [[proxy, 'section: cannot be read as JSON data'], [throwing, 'section: cannot be read as JSON data'],
    [getter, 'section.layout: expected enumerable data properties'],
    [cycle, 'section.layout.self: expected acyclic JSON data']];
  for (const [value, message] of cases) {
    const error = thrown(() => migrateSection(value));
    assert.ok(error instanceof StoredSectionError);
    assert.equal(error.message, message);
    assert.deepEqual(readStoredSection(value), { fault: message });
  }
  assert.equal(ran, 0);
});

test('records with no prototype are read as data, and no value is coerced to text unless it is text', () => {
  const plain = stored();
  const bare = Object.assign(Object.create(null), plain.layout.grid);
  plain.layout.grid = bare;
  assert.deepEqual(migrateSection(plain).section.layout.grid, { row: 'token:row.m', gap: 'token:gap.s' });
  const odd = stored();
  odd.layout.grid = { row: Object.create(null), gap: 'sm' };
  const error = thrown(() => migrateSection(odd));
  assert.ok(error instanceof StoredSectionError);
  assert.equal(typeof error.message, 'string');
});

test('a shared-reference bomb or a deep chain is refused fast: no hang, no out-of-memory, no stack overflow', () => {
  /** @type {(depth: number, end: unknown, wrap: (inner: unknown) => unknown) => any} */
  const chain = (depth, end, wrap) => { for (let i = 0; i < depth; i++) end = wrap(end); return end; };
  const bomb = chain(30, { a: 1 }, (d) => ({ l: d, r: d })); // 31 objects; 2^30 nodes once each alias is copied
  const shared = chain(20, { end: true }, (d) => ({ d })), near = stored(), far = stored(), past = stored();
  near.layout.extra = { one: shared, two: shared };
  far.layout.extra = { one: shared, wrap: chain(45, { two: shared }, (w) => ({ w })) };
  past.layout.extra = chain(64, true, (x) => ({ x })); // 65 deep; place-read alone would say 32
  assert.ok(migrateSection(near).section);
  const deep = [chain(100000, 1, (x) => [x]), chain(100000, 1, (x) => ({ x })), far, past];
  for (const value of [bomb, ...deep]) {
    const started = Date.now(), error = thrown(() => migrateSection(value));
    assert.ok(error instanceof StoredSectionError);
    assert.deepEqual([error.code, error.message], ['stored-data', 'section: cannot be read as JSON data']);
    assert.ok(Date.now() - started < 2000, `refused in ${Date.now() - started} ms`);
  }
});
