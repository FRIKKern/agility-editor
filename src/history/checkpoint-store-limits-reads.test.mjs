// What a checkpoint store reads of caller data: once per call, as own data, within a step and depth budget.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  createCheckpointStore, listCheckpoints, loadCheckpoint, pinCheckpoint, pruneCheckpoints, saveCheckpoint,
} from './checkpoint-store.js';
import { DEPTH, STEPS, newReader } from './checkpoint-store-read.js';

/** @param {unknown} [meta] */
const stageOne = (meta = { note: 'Shared' }) => ({
  stage: 1, docId: 'story', doc: { type: 'page', blocks: [], meta }, schema: { type: 'page', fields: [] }, values: {},
});
const empty = () => createCheckpointStore();
/** @param {unknown} input */
const save = (input) => saveCheckpoint(empty(), input);
/** A plain copy with keys inserted sorted, as the store copies. @param {unknown} value @returns {unknown} */
function sortedCopy(value) {
  if (Array.isArray(value)) return value.map(sortedCopy);
  if (value === null || typeof value !== 'object') return value;
  const record = /** @type {Record<string, unknown>} */ (value);
  return Object.fromEntries(Object.keys(record).sort().map((key) => [key, sortedCopy(record[key])]));
}
/** @param {unknown} value */
const expectedId = (value) =>
  `checkpoint-v1-${createHash('sha256').update(JSON.stringify(sortedCopy(value))).digest('hex')}`;
const SPENT = new RegExp(`^TypeError: snapshot: expected JSON data within ${STEPS} values and ${DEPTH} levels$`);

/** A proxy over `target` that counts each trap by name and lists keys in reverse.
 * @param {object} target @param {Record<string, number>} calls */
function counted(target, calls) {
  /** @param {string} name */
  const tick = (name) => { calls[name] = (calls[name] ?? 0) + 1; };
  return new Proxy(target, {
    get(t, key, receiver) { tick('get'); return Reflect.get(t, key, receiver); },
    ownKeys(t) { tick('ownKeys'); return Reflect.ownKeys(t).reverse(); },
    getOwnPropertyDescriptor(t, key) {
      tick(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    getPrototypeOf(t) { tick('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
}

/** @param {number} n */
function nest(n) {
  /** @type {unknown} */ let value = 1;
  for (let i = 0; i < n; i++) value = { value };
  return value;
}

test('a record and a list behind reversed ownKeys keep sorted keys and index order, each key described once', () => {
  /** @type {Record<string, number>} */ const calls = {};
  /** @type {Record<string, number>} */ const listCalls = {};
  const list = counted(['x', 'y', 'z'], listCalls);
  const meta = counted({ list, b: 2, a: 1, 10: 'ten', 2: 'two' }, calls);
  const plain = stageOne({ 2: 'two', 10: 'ten', a: 1, b: 2, list: ['x', 'y', 'z'] });
  const { store, id } = save(stageOne(meta));
  for (const counts of [calls, listCalls]) {
    for (const key of Object.keys(counts)) if (key.startsWith('describe:')) assert.equal(counts[key], 1, key);
    assert.equal(counts.get, undefined);
  }
  assert.deepEqual(Object.keys(listCalls).filter((key) => key.startsWith('describe:')),
    ['describe:length', 'describe:0', 'describe:1', 'describe:2']);
  assert.equal(id, expectedId(plain));
  assert.deepEqual(loadCheckpoint(store, id), plain);
});

test('a value met twice is read once per call, across the store and the snapshot', () => {
  /** @type {Record<string, number>} */ const calls = {};
  const first = save(stageOne());
  const raw = JSON.parse(JSON.stringify(first.store));
  const shared = counted({ note: 'Shared' }, calls);
  raw.entries[0].snapshot.doc.meta = shared;
  const { store, id } = saveCheckpoint(raw, stageOne([shared, shared]));
  assert.deepEqual(calls, { getPrototypeOf: 1, ownKeys: 1, 'describe:note': 1 });
  assert.equal(listCheckpoints(store).length, 2);
  assert.deepEqual(loadCheckpoint(store, id), stageOne([{ note: 'Shared' }, { note: 'Shared' }]));
  assert.equal(Object.isFrozen(raw), false);
});

test('accessors and proxy gets never run, and a cycle is refused as main refuses it', () => {
  let ran = 0;
  const meta = { get note() { ran++; return 'x'; } };
  assert.throws(() => save(stageOne(meta)), /^TypeError: snapshot\.doc\.meta: expected enumerable data properties$/);
  /** @type {Record<string, number>} */ const calls = {};
  save(stageOne(counted({ note: 'x' }, calls)));
  assert.equal(calls.get, undefined);
  /** @type {{ self?: unknown }} */ const cycle = {};
  cycle.self = [cycle];
  assert.throws(() => save(stageOne(cycle)), /^TypeError: snapshot\.doc\.meta\.self\.0: expected acyclic JSON data$/);
  assert.equal(ran, 0);
});

test('a trap that throws or a revoked proxy reads as unreadable, never as what the trap threw', () => {
  const thrown = new RangeError('planted');
  const traps = ['ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf'];
  for (const trap of traps) {
    const meta = new Proxy({ a: 1 }, { [trap]() { throw thrown; } });
    assert.throws(() => save(stageOne(meta)), (error) => error !== thrown && error instanceof TypeError
      && error.message === 'cannot be read as JSON data');
  }
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.throws(() => save(stageOne(proxy)), /^TypeError: cannot be read as JSON data$/);
  assert.throws(() => createCheckpointStore(proxy), /^TypeError: cannot be read as JSON data$/);
});

test('a list whose keys disagree with its length is refused before a slot is described', () => {
  /** @type {Record<string, number>} */ const calls = {};
  const lying = new Proxy([], {
    ownKeys() { calls.ownKeys = (calls.ownKeys ?? 0) + 1; return ['length', '0']; },
    getOwnPropertyDescriptor(t, key) { calls[String(key)] = (calls[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(t, key); },
  });
  assert.throws(() => save(stageOne(lying)), /^TypeError: snapshot\.doc\.meta: expected a dense list$/);
  assert.deepEqual(calls, { ownKeys: 1, length: 1 });
  assert.throws(() => save(stageOne([1, , 2])), /expected a dense list/);
});

test('a list with the right key count but wrong index names is refused before any index read', () => {
  const list = [10, 20];
  /** @param {string} name */
  function refused(name) {
    const reads = [];
    const proxy = new Proxy(list, {
      ownKeys() { reads.push('keys'); return ['0', name, 'length']; },
      getOwnPropertyDescriptor(target, key) {
        reads.push(key);
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      get(target, key) { reads.push(key); return Reflect.get(target, key); },
    });
    assert.throws(() => newReader().copy(proxy, 'list'), /^TypeError: list: expected a dense list$/, name);
    assert.deepEqual(reads, ['keys', 'length']);
  }
  refused('2');
  refused('01');
  refused('-1');
  refused('1.5');
  assert.deepEqual(newReader().copy(list, 'list'), [10, 20]);
});

test('keys are charged before a descriptor is read, and depth is bounded', () => {
  let described = 0;
  const wide = new Proxy({}, {
    ownKeys: () => Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor() { described++; return { value: 1, enumerable: true, configurable: true }; },
  });
  assert.throws(() => save(stageOne(wide)), SPENT);
  assert.equal(described, 0);
  // A snapshot is read as it will sit in a store (store.entries[i].snapshot), and its meta two levels further.
  assert.equal(save(stageOne(nest(DEPTH - 5))).id, expectedId(stageOne(nest(DEPTH - 5))));
  assert.throws(() => save(stageOne(nest(DEPTH - 4))), SPENT);
  assert.throws(() => createCheckpointStore(nest(DEPTH + 1)), /^TypeError: store: expected JSON data within/);
});

test('every snapshot a save admits reads back from its store\'s JSON, at each depth up to the limit', () => {
  let saved = 0;
  for (let n = DEPTH - 8; n <= DEPTH; n++) {
    /** @type {{ store: import('./checkpoint-store.js').Store, id: string } | null} */ let got = null;
    try {
      got = save(stageOne(nest(n)));
    } catch (error) {
      assert.match(String(error), SPENT);
    }
    if (got === null) continue;
    saved++;
    const back = createCheckpointStore(JSON.parse(JSON.stringify(got.store)));
    assert.deepEqual(loadCheckpoint(back, got.id), loadCheckpoint(got.store, got.id));
  }
  assert.equal(saved, 4);
});

test('a list met again costs what the same list costs fresh, its length charged once', () => {
  // A list of n empty lists costs 5n + 3 reads, shared or not: n = 199999 fits STEPS and n = 200000 does not.
  assert.equal(STEPS, 1000000);
  for (const [n, fits] of /** @type {[number, boolean][]} */ ([[199999, true], [200000, false]])) {
    for (const list of [Array(n).fill([]), Array.from({ length: n }, () => [])]) {
      const read = () => newReader().copy(list, 'list');
      if (fits) assert.equal(/** @type {unknown[]} */ (read()).length, n);
      else assert.throws(read, /^TypeError: list: expected JSON data within/);
    }
  }
  const got = save(stageOne(Array(39000).fill([])));
  assert.deepEqual(loadCheckpoint(got.store, got.id), stageOne(Array.from({ length: 39000 }, () => [])));
});

test('a shared value is charged its whole size each time it is met', () => {
  const shared = Array(100000).fill(1);
  assert.equal(save(stageOne([shared])).id, expectedId(stageOne([shared])));
  assert.throws(() => save(stageOne([shared, shared, shared, shared, shared, shared])), SPENT);
  /** @type {unknown} */ let dag = 1;
  for (let i = 0; i < 40; i++) dag = [dag, dag];
  const start = Date.now();
  assert.throws(() => save(stageOne(dag)), SPENT);
  assert.ok(Date.now() - start < 5000);
});

test('only undefined takes a default, and a refused call leaves caller data unfrozen', () => {
  assert.throws(() => createCheckpointStore(null), /^TypeError: store: expected a version 1 checkpoint store$/);
  assert.deepEqual(listCheckpoints(createCheckpointStore(undefined)), []);
  const { store, id } = save(stageOne());
  assert.throws(() => pinCheckpoint(store, id, /** @type {boolean} */ (/** @type {unknown} */ (null))), /boolean/);
  assert.equal(pinCheckpoint(store, id, undefined).entries[0].pinned, true);
  assert.throws(() => pruneCheckpoints(store, /** @type {number} */ (/** @type {unknown} */ (null))), /safe integer/);
  assert.equal(pruneCheckpoints(store, undefined), store);
  const raw = JSON.parse(JSON.stringify(store)), input = stageOne({ bad: undefined });
  assert.throws(() => saveCheckpoint(raw, input), /expected acyclic JSON data/);
  assert.equal(Object.isFrozen(raw.entries[0]), false);
  assert.equal(Object.isFrozen(input.doc), false);
  assert.throws(() => pinCheckpoint(raw, 'absent', /** @type {boolean} */ (/** @type {unknown} */ ('yes'))),
    /^TypeError: id: unknown checkpoint$/);
});

test('refusals keep main\'s order and words', () => {
  const { store, id } = save(stageOne());
  const raw = JSON.parse(JSON.stringify(store));
  raw.entries[0].pinned = 1;
  assert.throws(() => pruneCheckpoints(raw, -1), /^TypeError: store\.entries\[0\]: invalid checkpoint entry$/);
  assert.throws(() => save({ ...stageOne(), stage: 3 }), /^TypeError: snapshot: expected a Stage 1 or Stage 2/);
  assert.throws(() => save({ ...stageOne(), extra: 1 }), /^TypeError: snapshot: Stage 1 requires/);
  assert.throws(() => save({ [Symbol('s')]: 1 }), /^TypeError: snapshot: expected string keys$/);
  assert.throws(() => save(() => 1), /^TypeError: snapshot: expected acyclic JSON data$/);
  assert.throws(() => save(new Date()), /^TypeError: snapshot: expected acyclic JSON data$/);
  assert.equal(loadCheckpoint(JSON.parse(JSON.stringify(store)), id)?.stage, 1);
});
