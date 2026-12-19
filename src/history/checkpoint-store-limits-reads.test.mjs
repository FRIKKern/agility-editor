// What a checkpoint store reads of caller data: once per call, as own data, within a step and depth budget.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  createCheckpointStore, listCheckpoints, loadCheckpoint, pinCheckpoint, pruneCheckpoints, saveCheckpoint,
} from './checkpoint-store.js';
import { DEPTH, STEPS } from './checkpoint-store-read.js';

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

test('keys are charged before a descriptor is read, and depth is bounded', () => {
  let described = 0;
  const wide = new Proxy({}, {
    ownKeys: () => Array.from({ length: STEPS + 1 }, (_, i) => `k${i}`),
    getOwnPropertyDescriptor() { described++; return { value: 1, enumerable: true, configurable: true }; },
  });
  assert.throws(() => save(stageOne(wide)), SPENT);
  assert.equal(described, 0);
  // The meta record sits two levels below the snapshot, so its own nesting may reach DEPTH - 2 levels.
  assert.equal(save(stageOne(nest(DEPTH - 2))).id, expectedId(stageOne(nest(DEPTH - 2))));
  assert.throws(() => save(stageOne(nest(DEPTH - 1))), SPENT);
  assert.throws(() => createCheckpointStore(nest(DEPTH + 1)), /^TypeError: store: expected JSON data within/);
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

test('built-ins and prototype members replaced after load change no id and admit nothing', () => {
  const base = save(stageOne());
  const overlay = { candidate: { nodes: [] }, translation: { ok: true, violations: [] },
    comparison: { decision: 'use-stage-2' }, decision: 'use-stage-2' };
  const input = { stage: 2, base: base.id, overlays: { email: overlay } };
  const missing = { stage: 2, base: base.id, overlays: { email: { ...overlay, candidate: undefined } } };
  delete missing.overlays.email.candidate;
  const want = expectedId(input), baseWant = expectedId(stageOne());
  const none = () => [], yes = () => true, no = () => false, planted = () => 'planted';
  /** @type {[object, PropertyKey, unknown][]} */
  const plants = [[Object.prototype, 'candidate', { nodes: [] }], [Object.prototype, 'toJSON', planted],
    [Object.prototype, 'stage', 1], [Object, 'keys', none], [Object, 'entries', none], [Object, 'freeze', none],
    [JSON, 'stringify', planted], [Array, 'from', none], [Array, 'isArray', no], [Set.prototype, 'has', yes],
    [Array.prototype, 'map', none], [Array.prototype, 'find', none], [Array.prototype, 'some', yes],
    [Array.prototype, 'filter', none], [Array.prototype, Symbol.iterator, function* list() { yield 'planted'; }],
    [String.prototype, 'padStart', planted], [String.prototype, 'trim', planted]];
  const before = plants.map(([target, key]) => Reflect.getOwnPropertyDescriptor(target, key));
  try {
    // Indexed, not destructured: the planted iterator would otherwise feed the loop itself.
    for (let i = 0; i < plants.length; i++) {
      Reflect.defineProperty(plants[i][0], plants[i][1], { value: plants[i][2], writable: true, configurable: true });
    }
    assert.equal(save(stageOne()).id, baseWant);
    const { store, id } = saveCheckpoint(base.store, input);
    assert.equal(id, want);
    assert.equal(listCheckpoints(store).length, 2);
    assert.throws(() => saveCheckpoint(base.store, missing), /approved Taste iteration/);
  } finally {
    for (let i = plants.length - 1; i >= 0; i--) {
      const target = plants[i][0], key = plants[i][1], entry = before[i];
      if (entry) Reflect.defineProperty(target, key, entry);
      else Reflect.deleteProperty(target, key);
    }
  }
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
