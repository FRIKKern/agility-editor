import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts, diffDocs as diffSnapshots } from './doc-diff.js';
import { MAX_DEPTH, MAX_STEPS } from './doc-diff-read.js';

// The limits of one doc-diff call: every visit (memo hits and primitives included) and every own key count against
// one budget made for that call, depth is checked on every visit, and a cycle stops. Each is a RangeError that names
// the snapshot it was reading.

/** @typedef {Parameters<typeof diffSnapshots>[0]} Snapshot */
/** Hostile input, typed as a snapshot. @param {unknown} value */
const snap = (value) => /** @type {Snapshot} */ (value);
/** A value to write hostile keys onto. @param {unknown} value */
const as = (value) => /** @type {Record<PropertyKey, unknown>} */ (value);
/** @param {unknown} before @param {unknown} after */
const diffDocs = (before, after) => diffSnapshots(snap(before), snap(after));
/** @param {unknown} base @param {unknown} left @param {unknown} right */
const compare = (base, left, right) => detectConcurrentConflicts(snap(base), snap(left), snap(right));

function draft() {
  return { section: { id: 'hero', type: 'section',
    blocks: [{ id: 'a', type: 'heading', text: 'A' }, { id: 'b', type: 'heading', text: 'B' }] } };
}
function edited() {
  const next = draft();
  next.section.blocks[1].text = 'Revised';
  return next;
}
const EXPECTED = diffDocs(draft(), edited());

test('keys are counted before one is described, against one budget per call', () => {
  let described = 0;
  const keys = Array.from({ length: MAX_STEPS + 1 }, (_, i) => `k${i}`);
  const wide = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor() { described++; return undefined; } });
  assert.throws(() => diffDocs(draft(), wide), (error) => error instanceof RangeError
    && error.message === `after takes more than ${MAX_STEPS} reads`);
  assert.equal(described, 0);
});

/** A list of `count` references to one list of 1000 references to one empty object. @param {number} count */
function shared(count) {
  const empty = {};
  const row = Array.from({ length: 1000 }, () => empty);
  return Array.from({ length: count }, () => row);
}

test('memo hits are counted once per path, so they alone can spend the budget', () => {
  // Three objects: about 2500 own keys, as many descriptors and no primitive at all. Every other visit is a memo
  // hit on `row` or the empty object, and 1500 paths through `row` meet the empty object 1.5 million times.
  const next = draft(), again = draft();
  as(next.section.blocks[0]).items = shared(1500);
  assert.throws(() => diffDocs(next, again), (error) => error instanceof RangeError
    && error.message === `before takes more than ${MAX_STEPS} reads`);
  // The budget is the call's own: two calls each under it both pass, and a refused call leaves none spent.
  const items = shared(400);
  as(next.section.blocks[0]).items = items;
  as(again.section.blocks[0]).items = items;
  assert.deepEqual(diffDocs(next, again), []);
  assert.deepEqual(diffDocs(next, again), []);
  assert.deepEqual(diffDocs(draft(), edited()), EXPECTED);
});

/** `levels` objects nested under `x`, ending in `leaf`. @param {number} levels @param {unknown} leaf */
function nest(levels, leaf) {
  let node = leaf;
  for (let i = 0; i < levels; i++) node = { x: node };
  return node;
}

test('depth is checked on every visit, a primitive or undefined at the bottom too, whatever the order', () => {
  assert.deepEqual(diffDocs(nest(MAX_DEPTH, 'leaf'), nest(MAX_DEPTH, 'leaf')), []);
  for (const leaf of ['leaf', undefined, null]) {
    assert.throws(() => diffDocs(nest(MAX_DEPTH + 1, leaf), {}), (error) => error instanceof RangeError
      && error.message === `before nests deeper than ${MAX_DEPTH} levels`);
  }
  // A shared object met shallow first is still too deep where it is met again.
  const once = nest(10, 1);
  const deep = nest(MAX_DEPTH - 5, once);
  for (const snapshot of [{ a: once, b: deep }, { b: deep, a: once }]) {
    assert.throws(() => diffDocs({}, snapshot), /: after nests deeper than/);
  }
});

test('a cycle is a RangeError naming the snapshot', () => {
  const next = draft();
  as(next.section.blocks[0]).blocks = next.section.blocks;
  assert.throws(() => compare(draft(), draft(), next), (error) => error instanceof RangeError
    && error.message === 'right nests inside itself');
});

test('every hole of a list counts on every visit, a shared sparse list too', () => {
  const huge = draft();
  as(huge.section.blocks[0]).items = new Array(2 ** 32 - 1);
  assert.throws(() => diffDocs(draft(), huge), (error) => error instanceof RangeError
    && error.message === `after takes more than ${MAX_STEPS} reads`);
  /** @param {number} count */
  const holes = (count) => Array.from({ length: count }, () => new Array(1000));
  const next = draft(), again = draft();
  as(next.section.blocks[0]).items = holes(1500);
  assert.throws(() => compare(next, draft(), draft()), (error) => error instanceof RangeError
    && error.message === `base takes more than ${MAX_STEPS} reads`);
  const items = holes(1)[0];
  as(next.section.blocks[0]).items = Array.from({ length: 400 }, () => items);
  as(again.section.blocks[0]).items = Array.from({ length: 400 }, () => items);
  assert.deepEqual(diffDocs(next, again), []);
});
