import assert from 'node:assert/strict';
import test from 'node:test';
import { detectConcurrentConflicts, diffDocs as diffSnapshots } from './doc-diff.js';
import { MAX_DEPTH } from './doc-diff-read.js';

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
