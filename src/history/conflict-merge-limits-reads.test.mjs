import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeBlockRevisions, resolveConflictChoice } from './conflict-merge.js';
import * as read from './conflict-merge-read.js';
import { PERSON } from './stack.js';

const { MAX_DEPTH, MAX_STEPS, jsonReader, sortStrings } = read;

/** @typedef {{ rev: string, actor: string, checkpointId: string, prevRev?: string, block: Record<string, unknown>,
 *   doc: Record<string, Record<string, unknown>>, surfaces: Record<string, Record<string, number>> }} Rev */
/** @param {string} rev @param {string} actor @param {string} [prevRev] @returns {Rev} */
function revisionOf(rev, actor, prevRev) {
  return { rev, actor, checkpointId: 'cp-1', ...(prevRev === undefined ? {} : { prevRev }),
    block: { id: 'title', type: 'heading', heading: 'First', level: 1, binding: { field: 'story.title' } },
    doc: { story: { title: 'First', subtitle: 'Notes' } }, surfaces: { mail: { inset: 2 }, tui: { width: 80 } } };
}
const trio = () => [revisionOf('base', PERSON), revisionOf('left', PERSON, 'base'),
  revisionOf('right', 'agent', 'base')];

/** A proxy over `target` that counts each trap and fails every read by `get`. @param {object} target
 * @param {Record<string, number>} log @param {{ reverse?: boolean }} [options] */
function counted(target, log, options = {}) {
  const bump = (/** @type {string} */ name) => { log[name] = (log[name] ?? 0) + 1; };
  return new Proxy(target, {
    get() { bump('get'); throw new Error('get trap ran'); },
    getPrototypeOf(t) { bump('proto'); return Reflect.getPrototypeOf(t); },
    ownKeys(t) {
      bump('keys');
      const keys = Reflect.ownKeys(t);
      return options.reverse ? keys.reverse() : keys;
    },
    getOwnPropertyDescriptor(t, key) {
      bump(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
}

test('the reader exports no sentinel and answers a null-prototype { ok, value }', () => {
  assert.deepEqual(Object.keys(read).sort(), ['MAX_DEPTH', 'MAX_STEPS', 'has', 'jsonReader', 'put', 'sortStrings']);
  const reader = jsonReader((path, message) => { throw new TypeError(`${path}: ${message}`); });
  const got = reader.copy({ b: 1, a: [true, null] }, 'x');
  assert.equal(Object.getPrototypeOf(got), null);
  assert.deepEqual(Object.keys(got), ['ok', 'value']);
  assert.equal(got.ok, true);
  assert.deepEqual(Object.keys(got.value), ['a', 'b']);
  assert.ok(Object.isFrozen(reader));
});

test('reads each object once per call: a doc shared by all three revisions is described once', () => {
  /** @type {Record<string, number>} */ const log = {};
  const doc = counted({ story: { title: 'Same' } }, log);
  const [base, left, right] = trio();
  base.doc = left.doc = right.doc = doc;
  const result = mergeBlockRevisions(base, left, right);
  assert.equal(result.ok, true);
  assert.deepEqual(result.merged?.doc, { story: { title: 'Same' } });
  assert.deepEqual(log, { proto: 1, keys: 1, 'describe:story': 1 });
  // A second call is a new reader: it reads again, once.
  mergeBlockRevisions(base, left, right);
  assert.deepEqual(log, { proto: 2, keys: 2, 'describe:story': 2 });
});

test('a revisited object is copied apart each time, so no copy is shared or frozen twice', () => {
  const shared = { inset: 2 };
  const [base, left, right] = trio();
  base.surfaces = left.surfaces = { mail: shared, tui: shared };
  right.surfaces = { mail: { inset: 4 }, tui: shared };
  const result = mergeBlockRevisions(base, left, right);
  assert.equal(result.ok, true);
  assert.deepEqual(result.merged?.surfaces, { email: { inset: 4 }, tui: { inset: 2 } });
  assert.notEqual(result.merged?.surfaces.email, result.merged?.surfaces.tui);
  assert.equal(Object.isFrozen(shared), false);
});

test('keeps index order under a reversed ownKeys and sorts record keys', () => {
  /** @type {Record<string, number>} */ const log = {};
  const [base, left, right] = trio();
  right.block = { ...right.block, blocks: counted(['a', 'b', 'c'], log, { reverse: true }),
    meta: counted({ z: 1, a: 2, m: 3 }, log, { reverse: true }) };
  const result = mergeBlockRevisions(base, left, right);
  assert.deepEqual(result.merged?.block.blocks, ['a', 'b', 'c']);
  assert.deepEqual(Object.keys(/** @type {object} */ (result.merged?.block.meta)), ['a', 'm', 'z']);
  assert.equal(log.get, undefined);
});

test('sortStrings matches Array.prototype.sort, reversed input included, and charges each pass', () => {
  const words = ['b', 'a', 'B', '__proto__', '10', '9', '', 'é', 'a'];
  assert.deepEqual(sortStrings(words), [...words].sort());
  assert.deepEqual(sortStrings([...words].reverse()), [...words].sort());
  let steps = 0;
  sortStrings(['a', 'b', 'c', 'd'], (n) => { steps += n; });
  assert.equal(steps, 4);
  steps = 0;
  sortStrings(['d', 'c', 'b', 'a'], (n) => { steps += n; });
  assert.equal(steps, 12);
});

test('refuses a cycle, revisited or not, and leaves nothing stuck as in progress', () => {
  const [base, left, right] = trio();
  const loop = { story: {} };
  loop.story.again = loop;
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: loop }), /acyclic JSON data/);
  const list = [];
  list.push(list);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: { list } }), /acyclic JSON data/);
  // The same objects merge fine once the cycle is cut, in a new call.
  delete loop.story.again;
  assert.equal(mergeBlockRevisions(base, left, { ...right, doc: loop }).ok, true);
});

test('a reader remembers a failed object as failed, a list among them, and never reads it again', () => {
  /** @type {Record<string, number>} */ const log = {};
  const target = [1];
  Object.defineProperty(target, '0', { get: () => 1, enumerable: true });
  const accessor = counted(target, log);
  const reader = jsonReader((path, message) => { throw new TypeError(`${path}: ${message}`); });
  assert.throws(() => reader.copy(accessor, 'x'), /enumerable data properties/);
  const seen = { ...log };
  assert.throws(() => reader.copy(accessor, 'x'), /cannot be read as JSON data/);
  assert.throws(() => reader.copy({ again: accessor }, 'y'), /cannot be read as JSON data/);
  assert.deepEqual(log, seen);
});

test('a revoked proxy or a throwing trap is a fresh TypeError, never what the trap threw', () => {
  const [base, left, right] = trio();
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  const planted = new Error('planted');
  const thrower = new Proxy({}, { ownKeys() { throw planted; } });
  for (const doc of [proxy, { nested: proxy }, thrower, [thrower]]) {
    assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: { story: doc } }),
      (error) => error instanceof TypeError && error !== planted && /cannot be read as JSON data/.test(error.message));
  }
});

test('the depth budget refuses deep data before the stack can', () => {
  const [base, left, right] = trio();
  /** @type {object} */ let deep = { end: true };
  for (let i = 0; i < MAX_DEPTH + 4; i++) deep = { deep };
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: deep }), /within the read budget/);
  /** @type {object} */ let fits = { end: true };
  for (let i = 0; i < MAX_DEPTH - 8; i++) fits = { fits };
  assert.equal(mergeBlockRevisions(base, left, { ...right, doc: { fits } }).ok, true);
});

test('the step budget charges memo hits, so a shared-node blow-up is refused quickly', () => {
  const [base, left, right] = trio();
  /** @type {unknown} */ let node = 'leaf';
  for (let i = 0; i < 40; i++) node = { a: node, b: node };
  const started = performance.now();
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: { node } }), /within the read budget/);
  assert.ok(performance.now() - started < 5000);
  assert.ok(MAX_STEPS >= 1 << 16);
});

test('a lying list length is refused without reading past what it holds', () => {
  /** @type {Record<string, number>} */ const log = {};
  const [base, left, right] = trio();
  const target = ['a'];
  const liar = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log[String(key)] = (log[String(key)] ?? 0) + 1;
      return key === 'length' ? { value: 2 ** 32 - 1, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: { liar } }), /dense list/);
  assert.deepEqual(log, { length: 1 });
  const holes = [1, , 3];
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, doc: { holes } }), /dense list/);
});

test('an explicit null for fieldPaths is refused, never defaulted; undefined is the default', () => {
  const [base, left, right] = trio();
  assert.throws(() => mergeBlockRevisions(base, left, right, /** @type {never} */ (null)), /safe field paths/);
  assert.equal(mergeBlockRevisions(base, left, right, undefined).ok, true);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, prevRev: 7 }), /revision, actor/);
  assert.throws(() => mergeBlockRevisions(base, left, { ...right, prevRev: null }), /branch of the base/);
});

test('resolving reads only this module\'s own frozen result', () => {
  const [base, left, right] = trio();
  left.block.heading = 'Left';
  right.block.heading = 'Right';
  const result = mergeBlockRevisions(base, left, right);
  /** @type {Record<string, number>} */ const log = {};
  assert.throws(() => resolveConflictChoice(/** @type {never} */ (counted({ ...result }, log)), '/block/heading',
    'keep-left'), /unresolved merge/);
  assert.deepEqual(log, {});
  assert.equal(resolveConflictChoice(result, '/block/heading', 'prefer-human').merged?.block.heading, 'Left');
});
