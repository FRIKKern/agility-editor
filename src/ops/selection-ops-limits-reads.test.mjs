// Selection reads each object once per call through one reader with built-ins taken at load: every own key is
// described at most once, a function is never read, a failed object is asked once, and every visit, memo hit, sort
// comparison and cloned key is charged to the call's own budget and depth, so a huge, deep or shared input returns the
// planner's empty answer instead of hanging, overflowing the stack or throwing.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterSelection, planBulkMove, planCompactStep, planLayerStep, selectInRect, selectRange,
} from './selection-ops.js';
import { MAX_DEPTH, MAX_VISITS, selectionReader } from './selection-read.js';

/** Any value, for a planner that takes caller data. @param {unknown} value @returns {never} */
const as = (value) => /** @type {never} */ (value);
/** One own value at the end of `path`, by Reflect.get. @param {unknown} value @param {PropertyKey[]} path
 * @returns {unknown} */
const at = (value, ...path) => path.reduce((v, k) => (v === null || typeof v !== 'object' ? undefined
  : Reflect.get(v, k)), value);
const raw = () => ({
  type: 'section', id: 's1',
  blocks: [{ id: 'lead', type: 'heading', role: 'headline' }, { id: 'media', type: 'figure' }, { id: 'note' }],
  layout: { mode: 'place', frames: {
    wide: { cols: 24, ref: true, places: { lead: { area: [2, 3, 4, 10] }, media: { area: [5, 11, 7, 16], z: 2 } } },
    compact: { cols: 8 },
  } },
});
/** A fresh section for a planner. @returns {never} */
const doc = () => as(raw());
const both = ['lead', 'media'];
const derivedDoc = () => { const d = raw(); Reflect.deleteProperty(d.layout.frames.wide, 'places'); return d; };
/** @returns {Record<string, unknown>} */
const derived = () => ({ lead: { area: [2, 3, 4, 10] }, media: { area: [5, 11, 7, 16] } });

/** A bulk move on a derived wide frame with `boxes` as its derived places. @param {unknown} boxes */
const move = (boxes) => planBulkMove(as(derivedDoc()), 'wide', both, [1, 0], { derived: as(boxes) });
/** `leaf` inside `levels` records. @param {number} levels @param {unknown} leaf */
const wrapped = (levels, leaf) => { let v = leaf; for (let i = 0; i < levels; i++) v = { v }; return v; };
/** A list whose proxy lists its keys backwards. @param {unknown[]} list */
const backwards = (list) => new Proxy(list, { ownKeys: (t) => Reflect.ownKeys(t).reverse() });

/** A proxy over `target` that counts each trap by key. @param {object} target @param {Map<string, number>} seen */
function counted(target, seen) {
  const bump = (/** @type {string} */ name) => seen.set(name, (seen.get(name) ?? 0) + 1);
  return new Proxy(target, {
    ownKeys: (t) => (bump('ownKeys'), Reflect.ownKeys(t)),
    getOwnPropertyDescriptor: (t, k) => (bump(`describe:${String(k)}`), Reflect.getOwnPropertyDescriptor(t, k)),
    get: (t, k, rx) => (bump(`get:${String(k)}`), Reflect.get(t, k, rx)),
    getPrototypeOf: (t) => (bump('getPrototypeOf'), Reflect.getPrototypeOf(t)),
    has: (t, k) => (bump(`has:${String(k)}`), Reflect.has(t, k)),
  });
}

test('each own key of a section read twice in one call is described once, and no get trap runs', () => {
  const places = new Map(), blocks = new Map(), section = raw();
  section.layout.frames.wide.places = as(counted(section.layout.frames.wide.places, places));
  section.blocks = as(counted(section.blocks, blocks));
  assert.equal(planLayerStep(as(section), 'wide', 'lead', 'forward').length, 2);
  for (const seen of [places, blocks]) {
    assert.equal(seen.get('ownKeys'), 1);
    for (const [name, count] of seen) assert.equal(count, 1, `${name} ran ${count} times`);
    assert.ok(![...seen.keys()].some((name) => name.startsWith('get:') || name.startsWith('has:')));
  }
  assert.equal(blocks.get('describe:length'), 1);
});

test('a function, a callable proxy included, is never read, and a failed object is asked once', () => {
  let traps = 0;
  const fn = new Proxy(() => {}, { ownKeys: () => (traps++, []), get: () => (traps++, undefined),
    getOwnPropertyDescriptor: () => (traps++, undefined) });
  assert.deepEqual(filterSelection(as(fn), both), []);
  assert.deepEqual(filterSelection(doc(), as(fn)), []);
  assert.deepEqual(filterSelection(doc(), both, as(fn)), both);
  assert.equal(traps, 0);
  let asked = 0;
  const failing = new Proxy({}, { ownKeys: () => { asked++; throw new Error('trap'); } });
  const section = raw();
  section.layout = as(failing);
  assert.deepEqual(planLayerStep(as(section), 'wide', 'lead', 'forward'), []);
  assert.equal(asked, 1);
});

test('built-ins replaced after load change no answer', () => {
  const saved = { iterator: Array.prototype[Symbol.iterator], has: Set.prototype.has, min: Math.min,
    safe: Number.isSafeInteger, push: Array.prototype.push, sort: Array.prototype.sort, keys: Object.keys };
  const before = [selectRange(doc(), 'note', 'lead'), selectInRect(doc(), 'wide', [1, 1, 10, 25]),
    planBulkMove(doc(), 'wide', both, [1, 1]), planLayerStep(doc(), 'wide', 'lead', 'forward')];
  /** @type {unknown[]} */ let after = [];
  try {
    Array.prototype[Symbol.iterator] = function* () { yield 'ghost'; };
    Set.prototype.has = () => true;
    Math.min = () => 0;
    Number.isSafeInteger = () => false;
    Array.prototype.push = () => 0;
    Array.prototype.sort = function () { return this; };
    Object.keys = () => ['ghost'];
    after = [selectRange(doc(), 'note', 'lead'), selectInRect(doc(), 'wide', [1, 1, 10, 25]),
      planBulkMove(doc(), 'wide', both, [1, 1]), planLayerStep(doc(), 'wide', 'lead', 'forward')];
  } finally {
    Object.assign(Array.prototype, { [Symbol.iterator]: saved.iterator, push: saved.push, sort: saved.sort });
    Object.assign(Set.prototype, { has: saved.has });
    Object.assign(Math, { min: saved.min });
    Object.assign(Number, { isSafeInteger: saved.safe });
    Object.assign(Object, { keys: saved.keys });
  }
  assert.deepEqual(after, before);
  assert.equal(before[0].length, 3);
  assert.equal(before[2].length, 2);
});

test('a list length that is no exact array length is none', () => {
  for (const length of ['2', 2.5, -1, 2 ** 32, NaN]) {
    const ids = new Proxy(['lead', 'media'], { getOwnPropertyDescriptor: (t, k) => (k === 'length'
      ? { value: length, writable: true, enumerable: false, configurable: false }
      : Reflect.getOwnPropertyDescriptor(t, k)) });
    assert.deepEqual(filterSelection(doc(), ids), [], `length ${String(length)}`);
  }
});

test('a huge list runs out of the call\'s budget and gives the empty answer, and the next call starts fresh', () => {
  const ids = Array.from({ length: MAX_VISITS + 1 }, () => 'lead');
  const started = performance.now();
  assert.deepEqual(filterSelection(doc(), ids), []);
  assert.deepEqual(planBulkMove(doc(), 'wide', ids, [1, 0]), []);
  assert.ok(performance.now() - started < 5000);
  assert.deepEqual(filterSelection(doc(), both), both);
});

test('memo hits are charged: one list met many times still runs out of budget', () => {
  const shared = Array.from({ length: 64 }, () => 0);
  const places = derived();
  for (let i = 0; i < 20_000; i++) places[`k${i}`] = { area: shared };
  assert.deepEqual(move(places), []);
  const few = derived();
  for (let i = 0; i < 10; i++) few[`k${i}`] = { area: shared };
  const ops = move(few);
  assert.equal(ops.length, 2);
  assert.notEqual(at(ops, 0, 'derived', 'k0', 'area'), shared);
  assert.deepEqual(at(ops, 0, 'derived', 'k9', 'area'), shared);
});

test('a derived copy keeps a list\'s trailing holes as a writable length, and drops cycles and functions', () => {
  const boxes = derived(), note = { area: [1, 1, 2, 2], tags: [1, , ,], fn() {}, self: {} };
  note.self = note;
  boxes.note = note;
  const ops = move(boxes), copy = /** @type {object} */ (at(ops, 0, 'derived', 'note'));
  const tags = /** @type {unknown[]} */ (at(copy, 'tags'));
  assert.equal(tags.length, 3);
  assert.equal(Object.hasOwn(tags, 2), false);
  assert.deepEqual(Object.getOwnPropertyDescriptor(tags, 'length'),
    { value: 3, writable: true, enumerable: false, configurable: false });
  assert.equal(Object.hasOwn(copy, 'self'), false);
  assert.equal(Object.hasOwn(copy, 'fn'), false);
});

test('a derived copy past MAX_DEPTH levels, or a shared DAG past the budget, is the empty answer, not a throw', () => {
  /** @param {number} levels */
  const nested = (levels) => { let v = {}; for (let i = 0; i < levels; i++) v = { v }; return v; };
  const deep = { ...derived(), extra: nested(MAX_DEPTH + 5) };
  assert.deepEqual(move(deep), []);
  const ok = move({ ...derived(), extra: nested(64) });
  assert.equal(ok.length, 2);
  /** @type {object} */ let dag = { leaf: 1 };
  for (let i = 0; i < 40; i++) dag = { a: dag, b: dag };
  const started = performance.now();
  assert.deepEqual(move({ ...derived(), dag }), []);
  assert.ok(performance.now() - started < 5000);
});

test('a list at depth past MAX_DEPTH stops on its length, as a memoized one does', () => {
  const r = selectionReader();
  assert.equal(r.guarded(() => r.list([1], MAX_DEPTH).length, -2), -2);
  const list = [1], fresh = selectionReader();
  assert.equal(fresh.guarded(() => fresh.list(list, 0).length, -2), 1);
  assert.equal(fresh.guarded(() => fresh.list(list, MAX_DEPTH).length, -2), -2);
});

test('a sort charges each comparison, so a sort past the budget stops the call', () => {
  const many = Array.from({ length: 1 << 17 }, (_, i) => -i);
  const r = selectionReader();
  assert.equal(r.guarded(() => r.sorted(many, (a, b) => a - b).length, -1), -1);
  const few = selectionReader(), sorted = few.guarded(() => few.sorted([3, 1, 2, 1], (a, b) => a - b), []);
  assert.deepEqual(sorted, [1, 1, 2, 3]);
  const small = raw();
  const places = { lead: { area: [1, 1, 2, 9] }, media: { area: [2, 1, 4, 9] } };
  small.layout.frames.compact = as({ cols: 8, places });
  assert.equal(planCompactStep(as(small), 'media', 'up').length, 2);
});

test('a list is read in index order, whatever order a proxy lists its keys in', () => {
  const section = raw();
  section.blocks = as(backwards([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
  assert.deepEqual(selectRange(as(section), 'a', 'c'), ['a', 'b', 'c']);
  assert.deepEqual(filterSelection(as(section), as(backwards(['c', 'a']))), ['a', 'c']);
  const down = planBulkMove(doc(), 'wide', both, as(backwards([1, 0])));
  assert.deepEqual(down, planBulkMove(doc(), 'wide', both, [1, 0]));
  assert.deepEqual(at(down, 0, 'area'), [3, 3, 5, 10]);
});

test('a scalar past MAX_DEPTH, or a failed list met again at MAX_DEPTH, stops the copy', () => {
  assert.deepEqual(move({ ...derived(), extra: wrapped(MAX_DEPTH - 1, 1) }), []);
  assert.equal(move({ ...derived(), extra: wrapped(MAX_DEPTH - 2, 1) }).length, 2);
  const bad = new Proxy([], { ownKeys: () => { throw new Error('trap'); } });
  assert.deepEqual(move({ ...derived(), a: bad, extra: wrapped(MAX_DEPTH - 2, bad) }), []);
  assert.equal(move({ ...derived(), a: bad, extra: wrapped(MAX_DEPTH - 3, bad) }).length, 2);
  assert.deepEqual(move({ ...derived(), extra: wrapped(MAX_DEPTH - 2, bad) }), []);
});

test('a record whose keys throw stays a record: pinned places, and a failed record at MAX_DEPTH, met twice', () => {
  const failing = () => new Proxy({}, { ownKeys: () => { throw new Error('trap'); } });
  const section = raw();
  section.layout.frames.wide.places = as(failing());
  const boxes = derived();
  assert.deepEqual(planBulkMove(as(section), 'wide', both, [1, 0], { derived: as(boxes) }), []);
  assert.deepEqual(selectInRect(as(section), 'wide', [1, 1, 10, 25], { derived: as(boxes) }), []);
  const bad = failing();
  assert.equal(move({ ...derived(), extra: wrapped(MAX_DEPTH - 2, bad) }).length, 2);
  assert.equal(move({ ...derived(), a: bad, extra: wrapped(MAX_DEPTH - 2, bad) }).length, 2);
});
