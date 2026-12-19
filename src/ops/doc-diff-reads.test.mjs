import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts, diffDocs as diffSnapshots } from './doc-diff.js';
import { MAX_DEPTH, MAX_STEPS } from './doc-diff-read.js';

// diffDocs and detectConcurrentConflicts read every snapshot of a call once, as own data: no getter, planted
// Object.prototype key, lying list, symbol key or trap decides a change, and a page that replaces a built-in the
// reader uses changes nothing. Every visit and own key is counted, so a shared object costs once per path.

/** @typedef {Parameters<typeof diffSnapshots>[0]} Snapshot */
/** Hostile input, typed as a snapshot. @param {unknown} value */
const snap = (value) => /** @type {Snapshot} */ (value);
/** A value to write hostile keys onto. @param {unknown} value */
const as = (value) => /** @type {Record<PropertyKey, unknown>} */ (value);
/** @param {unknown} before @param {unknown} after */
const diffDocs = (before, after) => diffSnapshots(snap(before), snap(after));
/** @param {unknown} base @param {unknown} left @param {unknown} right */
const compare = (base, left, right) => detectConcurrentConflicts(snap(base), snap(left), snap(right));
/** @type {Record<PropertyKey, unknown>} */ const objectProto = as(Object.prototype);

const box = (/** @type {number[]} */ area) => ({ area });
function draft() {
  return {
    doc: { copy: { title: 'Original' } },
    schema: { type: 'page', fields: [{ name: 'copy.title', type: 'string', title: 'Title' }] },
    section: {
      id: 'hero', type: 'section',
      blocks: [{ id: 'a', type: 'heading', text: 'A' }, { id: 'b', type: 'heading', text: 'B' }],
      layout: { mode: 'place', relations: [],
        frames: { wide: { cols: 24, places: { a: box([1, 1, 3, 4]), b: box([1, 8, 3, 11]) } } } },
    },
  };
}
function edited() {
  const next = draft();
  next.section.blocks[1].text = 'Revised';
  next.section.layout.frames.wide.places.a = box([1, 2, 3, 5]);
  next.doc.copy.title = 'Changed';
  return next;
}
const EXPECTED = diffDocs(draft(), edited());
const plain = (/** @type {unknown} */ value) => JSON.parse(JSON.stringify(value));

test('planted Object.prototype keys never run or supply a value', () => {
  const planted = ['type', 'id', 'sections', 'blocks', 'section', 'schema', 'doc', 'intent', 'authorIntent',
    'layout', 'frames', 'relations', 'places', 'pin', 'binding', 'field', 'fields', 'name', 'property', 'frame',
    'blockId', 'sectionId', 'area', 'rel', 'block', 'copy', 'title'];
  let ran = 0;
  /** @type {unknown} */ let ledger, conflicts;
  try {
    for (const key of planted) {
      Object.defineProperty(Object.prototype, key, { configurable: true, get() { ran++; return 'planted'; } });
    }
    ledger = diffDocs(draft(), edited());
    conflicts = compare(draft(), edited(), draft());
  } finally {
    for (const key of planted) delete objectProto[key];
  }
  assert.equal(ran, 0);
  assert.deepEqual(plain(ledger), plain(EXPECTED));
  assert.deepEqual(conflicts, { mergeable: true, conflicts: [] });
});

test('a getter on a snapshot, block or place never runs and counts as absent', () => {
  let ran = 0;
  const hidden = { get() { ran++; return 'Hidden'; }, enumerable: true };
  const next = edited();
  Object.defineProperty(next.section.blocks[1], 'text', hidden);
  Object.defineProperty(next, 'doc', hidden);
  const ledger = diffDocs(draft(), next);
  assert.equal(ran, 0);
  const content = ledger.find(({ kind, blockId }) => kind === 'block-content' && blockId === 'b');
  assert.deepEqual(content?.after, { type: 'heading' });
  assert.equal(ledger.find(({ kind }) => kind === 'field-value')?.after, undefined);
});

test('an object shared by every snapshot is read once per call, its traps never asked for a value', () => {
  const calls = { ownKeys: 0, describe: 0, get: 0 };
  const shared = new Proxy({ cols: 24, places: { a: box([1, 1, 3, 4]) } }, {
    ownKeys(target) { calls.ownKeys++; return Reflect.ownKeys(target); },
    getOwnPropertyDescriptor(target, key) { calls.describe++; return Reflect.getOwnPropertyDescriptor(target, key); },
    get(target, key, receiver) { calls.get++; return Reflect.get(target, key, receiver); },
  });
  const snap = () => ({ section: { id: 'hero', type: 'section', blocks: [{ id: 'a', type: 'heading' }],
    layout: { frames: { wide: shared, again: shared } } } });
  assert.deepEqual(compare(snap(), snap(), snap()), { mergeable: true, conflicts: [] });
  assert.deepEqual(calls, { ownKeys: 1, describe: 2, get: 0 });
});

test('a throwing or revoked proxy is a TypeError naming the snapshot, never what the trap threw', () => {
  const thrown = new Error('trap');
  const throwing = new Proxy({}, { ownKeys() { throw thrown; } });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  for (const bad of [throwing, proxy]) {
    const next = edited();
    as(next.section.blocks[0]).intent = bad;
    assert.throws(() => diffDocs(draft(), next), (error) => error instanceof TypeError && error !== thrown
      && /^after: could not be read$/.test(error.message));
    assert.throws(() => compare(draft(), draft(), next), /: right: could not be read$/);
  }
});

test('a list is checked whole before an item is described', () => {
  let described = 0;
  /** @param {unknown[]} target @param {string[] | null} keys */
  const list = (target, keys, hide = false) => new Proxy(target, {
    ownKeys: (t) => keys ?? Reflect.ownKeys(t),
    getOwnPropertyDescriptor(t, key) {
      if (key !== 'length') described++;
      return hide && key !== 'length' ? undefined : Reflect.getOwnPropertyDescriptor(t, key);
    },
  });
  /** @type {[unknown, RegExp][]} */ const cases = [
    [list([], ['0', 'length']), /past its length/],
    [list([1, 2], ['0', 'length']), /no holes/],
    [[, 1], /no holes/],
    [Object.defineProperty([0], 0, { get() { throw new Error('ran'); }, enumerable: true }), /data items/],
  ];
  for (const [items, message] of cases) {
    const next = draft();
    as(next.section.layout).relations = items;
    assert.throws(() => diffDocs(draft(), next), (error) => error instanceof TypeError
      && message.test(error.message) && error.message.startsWith('after: '));
  }
  assert.equal(described, 0);
  const next = draft();
  as(next.section.layout).relations = list([{ rel: 'lead', block: 'a' }], null, true);
  assert.throws(() => diffDocs(draft(), next), /: after: expected data items$/);
});

test('keys are counted before one is described, against one budget per call', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor() { described++; return undefined; } });
  assert.throws(() => diffDocs(draft(), wide), (error) => error instanceof RangeError
    && error.message === `after takes more than ${MAX_STEPS} reads`);
  assert.equal(described, 0);
});

/** A binary DAG `levels` deep: each level holds the next one twice, so a walk meets 2^levels leaves. */
function dag(/** @type {number} */ levels) {
  /** @type {unknown} */ let node = 'leaf';
  for (let i = 0; i < levels; i++) node = [node, node];
  return node;
}

test('memo hits are counted once per path, so a small shared object can spend the budget', () => {
  // 22 lists of 3 keys each: under 100 keys and descriptors, but over 8 million visits along every path.
  const shared = dag(22), next = draft(), again = draft();
  as(next.section.blocks[0]).items = shared;
  as(again.section.blocks[0]).items = shared;
  assert.throws(() => diffDocs(next, again), (error) => error instanceof RangeError
    && error.message === `before takes more than ${MAX_STEPS} reads`);
  // The budget is the call's own: two calls each under it both pass, and a refused call leaves none spent.
  const half = dag(17);
  as(next.section.blocks[0]).items = half;
  as(again.section.blocks[0]).items = half;
  assert.deepEqual(diffDocs(next, again), []);
  assert.deepEqual(diffDocs(next, again), []);
  assert.deepEqual(plain(diffDocs(draft(), edited())), plain(EXPECTED));
});

/** `levels` objects nested under `x`, ending in `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let node = leaf;
  for (let i = 0; i < levels; i++) node = { x: node };
  return node;
}

test('depth is checked on every visit, a primitive or undefined at the bottom too, whatever the order', () => {
  assert.deepEqual(diffDocs((nest(MAX_DEPTH, 'leaf')), nest(MAX_DEPTH, 'leaf')), []);
  for (const leaf of ['leaf', undefined, null]) {
    assert.throws(() => diffDocs((nest(MAX_DEPTH + 1, leaf)), {}), (error) => error instanceof RangeError
      && error.message === `before nests deeper than ${MAX_DEPTH} levels`);
  }
  // A shared object met shallow first is still too deep where it is met again.
  const shared = nest(10, 1);
  const deep = nest(MAX_DEPTH - 5, shared);
  for (const snapshot of [{ a: shared, b: deep }, { b: deep, a: shared }]) {
    assert.throws(() => diffDocs({}, snapshot), /: after nests deeper than/);
  }
});

test('a cycle is a RangeError naming the snapshot', () => {
  const next = draft();
  as(next.section.blocks[0]).blocks = next.section.blocks;
  assert.throws(() => compare(draft(), draft(), next), (error) => error instanceof RangeError
    && error.message === 'right nests inside itself');
});

test('symbol keys are ignored and non-enumerable data keys read as before', () => {
  const next = edited();
  as(next.section.blocks[1])[Symbol('note')] = 'ignored';
  // A non-enumerable key is left out of a block's content but still read by name, as on main.
  Object.defineProperty(next.section.blocks[0], 'note', { value: 'Hidden', enumerable: false });
  Object.defineProperty(next.section, 'blocks', { value: next.section.blocks, enumerable: false });
  Object.defineProperty(next, 'doc', { value: next.doc, enumerable: false });
  assert.deepEqual(plain(diffDocs(draft(), next)), plain(EXPECTED));
});

test('the ledger is detached from the input and from the next call', () => {
  const before = draft(), after = edited();
  const ledger = diffDocs(before, after);
  const move = ledger.find(({ kind }) => kind === 'placement');
  assert.deepEqual(move?.after, { area: [1, 2, 3, 5] });
  assert.notEqual(move?.after, after.section.layout.frames.wide.places.a);
  after.section.layout.frames.wide.places.a.area[0] = 9;
  assert.deepEqual(move?.after, { area: [1, 2, 3, 5] });
  assert.equal(Object.getPrototypeOf(move), Object.prototype);
  assert.deepEqual(diffDocs(draft(), edited()), EXPECTED);
});

test('a page that replaces a built-in the reader uses changes nothing', () => {
  const saved = { isArray: Array.isArray, keys: Object.keys, hasOwn: Object.hasOwn,
    describe: Object.getOwnPropertyDescriptor, reflectDescribe: Reflect.getOwnPropertyDescriptor,
    ownKeys: Reflect.ownKeys, get: WeakMap.prototype.get, set: WeakMap.prototype.set, has: WeakMap.prototype.has };
  const boom = () => { throw new Error('patched'); };
  /** @type {unknown} */ let ledger;
  try {
    Object.assign(Array, { isArray: boom });
    Object.assign(Object, { keys: boom, hasOwn: boom, getOwnPropertyDescriptor: boom });
    Object.assign(Reflect, { getOwnPropertyDescriptor: boom, ownKeys: boom });
    Object.assign(WeakMap.prototype, { get: boom, set: boom, has: boom });
    ledger = diffDocs(draft(), edited());
  } finally {
    Object.assign(Array, { isArray: saved.isArray });
    Object.assign(Object, { keys: saved.keys, hasOwn: saved.hasOwn, getOwnPropertyDescriptor: saved.describe });
    Object.assign(Reflect, { getOwnPropertyDescriptor: saved.reflectDescribe, ownKeys: saved.ownKeys });
    Object.assign(WeakMap.prototype, { get: saved.get, set: saved.set, has: saved.has });
  }
  assert.deepEqual(ledger, EXPECTED);
});
