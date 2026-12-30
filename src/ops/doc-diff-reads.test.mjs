import assert from 'node:assert/strict';
import test from 'node:test';
import { diffDocs as diffSnapshots } from './doc-diff.js';

// diffDocs and detectConcurrentConflicts read every snapshot of a call once, as own data: no getter, planted
// Object.prototype key, lying list, symbol key or trap decides a change, and a page that replaces a built-in the
// reader uses changes nothing. Every visit and own key is counted, so a shared object costs once per path.

/** @typedef {Parameters<typeof diffSnapshots>[0]} Snapshot */
/** Hostile input, typed as a snapshot. @param {unknown} value */
const snap = (value) => /** @type {Snapshot} */ (value);
/** @param {unknown} before @param {unknown} after */
const diffDocs = (before, after) => diffSnapshots(snap(before), snap(after));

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
