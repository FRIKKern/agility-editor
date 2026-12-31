// Selection reads each object once per call through one reader with built-ins taken at load: every own key is
// described at most once, a function is never read, a failed object is asked once, and every visit, memo hit, sort
// comparison and cloned key is charged to the call's own budget and depth, so a huge, deep or shared input returns the
// planner's empty answer instead of hanging, overflowing the stack or throwing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { filterSelection, planBulkMove, planCompactStep } from './selection-ops.js';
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

test('a huge list runs out of the call\'s budget and gives the empty answer, and the next call starts fresh', () => {
  const ids = Array.from({ length: MAX_VISITS + 1 }, () => 'lead');
  const started = performance.now();
  assert.deepEqual(filterSelection(doc(), ids), []);
  assert.deepEqual(planBulkMove(doc(), 'wide', ids, [1, 0]), []);
  assert.ok(performance.now() - started < 5000);
  assert.deepEqual(filterSelection(doc(), both), both);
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

test('a sort charges each comparison, so a sort past the budget stops the call', () => {
  // About 16 comparisons for each item: past the budget, though the items alone are far below it.
  const many = Array.from({ length: 70_000 }, (_, i) => -i);
  assert.ok(many.length < MAX_VISITS / 10);
  const r = selectionReader();
  assert.equal(r.guarded(() => r.sorted(many, (a, b) => a - b).length, -1), -1);
  const few = selectionReader(), sorted = few.guarded(() => few.sorted([3, 1, 2, 1], (a, b) => a - b), []);
  assert.deepEqual(sorted, [1, 1, 2, 3]);
  const small = raw();
  const places = { lead: { area: [1, 1, 2, 9] }, media: { area: [2, 1, 4, 9] } };
  small.layout.frames.compact = as({ cols: 8, places });
  assert.equal(planCompactStep(as(small), 'media', 'up').length, 2);
});
