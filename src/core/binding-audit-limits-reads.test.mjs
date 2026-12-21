// The binding audit reader's limits: a per-call budget charged for every visit, key, hole, walk step, compare and
// sort comparison; depth checked before a value is looked at; a list checked whole before any item is described;
// a failure remembered; and a stop token private to each call.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditBindings as typed } from './binding-audit.js';
import { MAX_DEPTH, MAX_STEPS, auditReader, sorted } from './binding-audit-read.js';

const auditBindings = /** @type {(input: unknown) => { ok: boolean, issues: Record<string, unknown>[] }} */ (
  /** @type {unknown} */ (typed));
/** @param {unknown} error */
const unreadable = (error) => error instanceof TypeError
  && /** @type {{ code?: unknown }} */ (/** @type {unknown} */ (error)).code === 'binding-audit-unreadable';
/** An input with `doc` and one web block bound to `a`. @param {unknown} doc */
const withDoc = (doc) => ({ doc, schema: { fields: [{ name: 'a', type: 'text', title: 'A' }] },
  surfaces: { web: { blocks: [{ id: 'h', type: 'heading', binding: { field: 'a' } }] } } });
/** A list `depth` levels deep, `leaf` innermost. @param {number} depth @param {unknown} leaf */
function nested(depth, leaf) {
  let value = leaf;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

test('a failed object stays failed: read once, refused again from the failure cache', () => {
  let reads = 0;
  const bad = new Proxy({}, { ownKeys() { reads++; throw new Error('trap'); } });
  const reader = auditReader();
  assert.throws(() => reader.copy(bad), (error) => error === reader.stop);
  assert.throws(() => reader.copy({ again: [bad] }), (error) => error === reader.stop);
  assert.equal(reads, 1);
  assert.throws(() => auditBindings(withDoc({ a: bad, b: [bad, bad], c: { d: bad } })), unreadable);
  assert.equal(reads, 2);
});

test('each call has its own stop token, and the caller only ever sees a fresh TypeError', () => {
  const one = auditReader(), two = auditReader();
  assert.notEqual(one.stop, two.stop);
  assert.ok(Object.isFrozen(one.stop) && Object.getPrototypeOf(one.stop) === null);
  const seen = new Set();
  for (let i = 0; i < 2; i++) {
    try {
      auditBindings(withDoc({ f() {} }));
      assert.fail('a function was read');
    } catch (error) {
      assert.ok(unreadable(error));
      assert.ok(!seen.has(error));
      seen.add(error);
    }
  }
});

test('a list whose index keys reach its length, or whose length is no count, is refused before any item', () => {
  /** @param {(string | symbol)[]} keys @param {unknown} length */
  const lying = (keys, length) => {
    /** @type {(string | symbol)[]} */ const asked = [];
    const proxy = new Proxy([], {
      ownKeys: () => [...keys, 'length'],
      getOwnPropertyDescriptor(target, key) {
        asked.push(key);
        return key === 'length' ? { value: length, writable: true, enumerable: false, configurable: false }
          : { value: 'item', writable: true, enumerable: true, configurable: true };
      },
    });
    return { proxy, asked };
  };
  /** @type {[(string | symbol)[], unknown][]} */
  const cases = [[['0', '1', '2'], 2], [['5'], 1], [['0'], -1], [['0'], 1.5], [['0'], '1'], [['0'], 2 ** 32]];
  for (const [keys, length] of cases) {
    const { proxy, asked } = lying(keys, length);
    assert.throws(() => auditBindings(withDoc({ list: proxy })), unreadable);
    assert.deepEqual(asked, ['length'], `${String(keys)} / ${String(length)}`);
  }
  const named = /** @type {string[] & { extra?: number }} */ (['a']);
  named.extra = 1;
  assert.deepEqual(auditReader().copy(named), named);
});

test('holes read as undefined and cost a step each, so a huge sparse length is refused at once', () => {
  const sparse = [];
  sparse[3] = { id: 'h', type: 'heading', binding: { field: 'a' } };
  const input = withDoc({ a: 'Visit' });
  input.surfaces.web.blocks = /** @type {never} */ (sparse);
  assert.deepEqual(auditBindings(input), { ok: true, issues: [] });
  const huge = [];
  huge.length = 2 ** 32 - 1;
  const started = Date.now();
  assert.throws(() => auditBindings(withDoc({ huge })), unreadable);
  assert.ok(Date.now() - started < 1000);
});

test('depth is checked before a value is looked at, a list length counting as a level', () => {
  for (const leaf of ['x', undefined, null]) {
    assert.doesNotThrow(() => auditReader().copy(nested(MAX_DEPTH, leaf)));
    const reader = auditReader();
    assert.throws(() => reader.copy(nested(MAX_DEPTH + 1, leaf)), (error) => error === reader.stop);
  }
  assert.doesNotThrow(() => auditReader().copy(nested(MAX_DEPTH - 1, [])));
  assert.throws(() => auditReader().copy(nested(MAX_DEPTH, [])));
  assert.throws(() => auditBindings(withDoc({ deep: nested(MAX_DEPTH, 'x') })), unreadable);
});

test('a shared part read again keeps its height, so sharing never lets content past the depth limit', () => {
  /** @type {boolean[]} */ const verdicts = [];
  for (const at of [MAX_DEPTH - 102, MAX_DEPTH - 101, MAX_DEPTH - 100, MAX_DEPTH - 99]) {
    const deep = nested(100, 'x');
    const fresh = () => auditReader().copy([nested(100, 'x'), nested(at, nested(100, 'x'))]);
    const shared = () => auditReader().copy([deep, nested(at, deep)]);
    let freshOk = true, sharedOk = true;
    try { fresh(); } catch { freshOk = false; }
    try { shared(); } catch { sharedOk = false; }
    assert.equal(sharedOk, freshOk, `at ${at}`);
    verdicts.push(sharedOk);
  }
  assert.deepEqual(verdicts, [true, true, false, false]);
});

test('a cycle is refused, through string and symbol keys alike, with no getter run', () => {
  const doc = /** @type {Record<PropertyKey, unknown>} */ ({ a: 'Visit' });
  doc.self = doc;
  assert.throws(() => auditBindings(withDoc(doc)), unreadable);
  const hidden = /** @type {Record<PropertyKey, unknown>} */ ({ a: 'Visit' });
  hidden[Symbol('loop')] = [hidden];
  assert.throws(() => auditBindings(withDoc(hidden)), unreadable);
  const quiet = { a: 'Visit' };
  Object.defineProperty(quiet, Symbol('get'), { get() { assert.fail('a symbol getter ran'); }, enumerable: true });
  assert.deepEqual(auditBindings(withDoc(quiet)), { ok: true, issues: [] });
});

test('walks over shared blocks are charged, so a block DAG with 2^40 paths is refused quickly', () => {
  /** @type {Record<string, unknown>} */ let block = { id: 'leaf', type: 'heading', binding: { field: 'a' } };
  for (let i = 0; i < 40; i++) block = { id: `b${i}`, type: 'section', blocks: [block, block] };
  const input = withDoc({ a: 'Visit' });
  input.surfaces.web = /** @type {never} */ (block);
  const started = Date.now();
  assert.throws(() => auditBindings(input), unreadable);
  assert.ok(Date.now() - started < 5000);
});

test('compares over shared values are charged, so equal DAGs with 2^40 paths are refused quickly', () => {
  const dag = () => {
    /** @type {unknown} */ let value = 'x';
    for (let i = 0; i < 40; i++) value = { l: value, r: value };
    return value;
  };
  const input = withDoc({ a: dag() });
  const overlays = { web: { ...input.surfaces.web, doc: { a: dag() } } };
  const started = Date.now();
  assert.throws(() => auditBindings({ ...input, overlays }), unreadable);
  assert.ok(Date.now() - started < 5000);
});

test('sort comparisons are charged to the same budget as the reads', () => {
  const names = Array.from({ length: 64 }, (_, i) => `f${(i * 37) % 64}`);
  const reader = auditReader();
  reader.charge(MAX_STEPS - 32);
  assert.deepEqual(sorted(['b'], reader), ['b']);
  assert.throws(() => sorted(names, reader), (error) => error === reader.stop);
  const roomy = auditReader();
  assert.deepEqual(sorted([...names], roomy), [...names].sort());
});

test('each name a picker weighs is charged, so many pickers over a large schema are refused', () => {
  const fields = Array.from({ length: 4096 }, (_, i) => ({ name: `f${i}`, type: 'text', title: `F${i}` }));
  const blocks = Array.from({ length: 400 }, (_, i) => ({ id: `b${i}`, type: 'heading', binding: { field: 'nope' } }));
  const started = Date.now();
  assert.throws(() => auditBindings({ doc: {}, schema: { fields }, surfaces: { web: { blocks } } }), unreadable);
  assert.ok(Date.now() - started < 10000);
  assert.doesNotThrow(() => auditBindings({ doc: {}, schema: { fields: fields.slice(0, 64) },
    surfaces: { web: { blocks: blocks.slice(0, 4) } } }));
});

test('the budget is per call: two calls each just under it both succeed', () => {
  const big = Array.from({ length: Math.floor(MAX_STEPS / 3) }, (_, i) => i);
  assert.deepEqual(auditBindings(withDoc({ a: 'Visit', big })), { ok: true, issues: [] });
  assert.deepEqual(auditBindings(withDoc({ a: 'Visit', big })), { ok: true, issues: [] });
  const over = Array.from({ length: MAX_STEPS }, (_, i) => i);
  assert.throws(() => auditBindings(withDoc({ a: 'Visit', over })), unreadable);
});

test('every visit is charged, memo hits included: one leaf shared past the budget is refused', () => {
  const leaf = {};
  const half = Math.floor(MAX_STEPS / 2);
  // Each slot costs a key and a visit; a memo hit is still a visit.
  assert.throws(() => auditReader().copy(new Array(half + 8).fill(leaf)));
  assert.doesNotThrow(() => auditReader().copy(new Array(half - 64).fill(leaf)));
});
