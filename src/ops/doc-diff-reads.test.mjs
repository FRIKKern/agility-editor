import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts, diffDocs as diffSnapshots } from './doc-diff.js';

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
    [Object.defineProperty([0], 0, { get() { throw new Error('ran'); }, enumerable: true }), /data items/],
    // A key that is no index refuses the list before its length or an item is described.
    [list([{ rel: 'lead' }], ['0', 'length', 'ghost']), /only index keys/],
    [list([{ rel: 'lead' }], ['0', '01', 'length']), /only index keys/],
    [Object.assign([1], { extra: 1 }), /only index keys/],
    [Object.assign([1], { [Symbol('note')]: 1 }), /only index keys/],
  ];
  for (const [items, message] of cases) {
    const next = draft();
    as(next.section.layout).relations = items;
    assert.throws(() => diffDocs(draft(), next), (error) => error instanceof TypeError
      && message.test(error.message) && error.message.startsWith('after: '));
  }
  assert.equal(described, 0);
  // A hole stays a hole, as on `main`: the list is read, not refused, and its present items are copied.
  for (const items of [list([1, 2], ['0', 'length']), [, 1]]) {
    const next = draft();
    as(next.section.layout).relations = items;
    assert.ok(Array.isArray(diffDocs(draft(), next)));
  }
  const next = draft();
  as(next.section.layout).relations = list([{ rel: 'lead', block: 'a' }], null, true);
  assert.throws(() => diffDocs(draft(), next), /: after: expected data items$/);
});

test('a function or callable proxy is refused before a trap fires, as a snapshot or deep in one', () => {
  let traps = 0;
  const count = () => { traps++; return undefined; };
  const callable = new Proxy(function snapshot() {}, { get: count, ownKeys() { traps++; return []; },
    getOwnPropertyDescriptor: count, getPrototypeOf() { traps++; return null; }, has() { traps++; return false; } });
  assert.throws(() => diffDocs(draft(), callable), (error) => error instanceof TypeError
    && error.message === 'after: expected data, not a function');
  const next = draft();
  as(next.section).blocks = [next.section.blocks[0], callable];
  assert.throws(() => compare(draft(), next, draft()), /: left: expected data, not a function$/);
  as(next.section.blocks[0]).text = () => 'Hidden';
  next.section.blocks.pop();
  assert.throws(() => diffDocs(next, draft()), /: before: expected data, not a function$/);
  assert.equal(traps, 0);
});

test('symbol keys on a record are ignored and non-enumerable data keys read as before', () => {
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

test('a hole in a list never reads an index planted on a prototype', () => {
  /** @type {unknown} */ let value;
  let ran = 0;
  /** @param {(next: ReturnType<typeof draft>) => void} edit */
  const hole = (edit) => { const next = draft(); edit(next); return next; };
  const gone = hole((n) => { n.section.blocks.shift(); });
  const moved = hole((n) => { n.section.layout.frames.wide.places.b = box([1, 5, 3, 12]); });
  const tags = () => hole((n) => { as(n.section.blocks[0]).tags = [, 1]; });
  /** @type {[unknown, (next: ReturnType<typeof draft>) => void, unknown][]} */ const cases = [
    [{ rel: 'lead', block: 'a' }, (n) => { as(n.section.layout).relations = [, { rel: 'lead', block: 'b' }]; }, gone],
    ['a', (n) => { as(n.section.layout).relations = [{ rel: 'align', blocks: [, 'b'] }]; }, gone],
    [1, (n) => { n.section.layout.frames.wide.places.a = box(/** @type {number[]} */ ([, 2, 3, 6])); }, moved],
  ];
  const slot = { writable: true, enumerable: true, configurable: true };
  for (const proto of [as(Array.prototype), objectProto]) {
    try {
      // Writes land as own items, so only reading a hole reaches the plant.
      Object.defineProperty(proto, 0, { configurable: true, get() { ran++; return value; },
        set(item) { Object.defineProperty(this, 0, { ...slot, value: item }); } });
      for (const [planted, edit, other] of cases) {
        value = planted;
        assert.deepEqual(compare(draft(), hole(edit), other).conflicts, []);
      }
      value = { id: 'ghost', type: 'heading' };
      assert.throws(() => diffDocs(draft(), hole((n) => { delete n.section.blocks[0]; })), TypeError);
      assert.deepEqual(diffDocs(tags(), tags()), []);
      const after = /** @type {{ tags: unknown[] }} */ (diffDocs(draft(), tags())[0].after);
      assert.equal(Object.hasOwn(after.tags, 0), false);
    } finally {
      delete proto[0];
    }
  }
  assert.equal(ran, 0);
});
