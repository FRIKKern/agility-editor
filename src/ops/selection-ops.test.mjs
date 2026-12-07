import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateSection } from '../model/place.js';
import { applyOp } from './place.js';
import { filterSelection, planBulkAlign, planBulkMove, selectInRect, selectRange } from './selection-ops.js';

/** @returns {import('../model/types.js').Section} */
const section = () => ({
  type: 'section', id: 's1',
  blocks: [
    { id: 'tail', type: 'text', role: 'copy', binding: { field: 'details.summary', fallback: '' } },
    { id: 'floating', type: 'text', role: 'copy', binding: { field: 'details.__proto__' } },
    { id: 'lead', type: 'heading', role: 'headline', binding: { field: 'hero.title' } },
    { id: 'media', type: 'figure', role: 'illustration' },
    { id: 'note', type: 'text', role: 'copy' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 24, ref: true,
        places: {
          lead: { area: [2, 3, 4, 10] },
          media: { area: [5, 11, 7, 16], focal: [0.3, 0.8], z: 2 },
          tail: { area: [7, 19, 10, 25] },
        },
      },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'lead' }],
  },
});

/** @returns {Record<string, import('../model/types.js').Place>} */
const compactPlaces = () => ({
  lead: { area: [2, 2, 4, 5] },
  media: { area: [4, 3, 6, 8], focal: [0.4, 0.7] },
  tail: { area: [6, 4, 8, 9] },
  note: { area: [8, 1, 9, 9] },
});

/** @typedef {ReturnType<typeof section>} Section */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {import('./place.js').ArrangeOp} ArrangeOp */
const ids = Object.freeze(['media', 'lead', 'tail', 'media']);

/** @param {string} id @param {number[]} area @returns {PlaceOp} */
const place = (id, area, frame = 'wide') => ({ op: 'place', section: 's1', frame, id, area });

/** @param {Section} before @param {ArrangeOp[]} ops */
function applyBatch(before, ops) {
  let next = before;
  /** @type {ArrangeOp[]} */
  const inverse = [];
  for (const op of ops) {
    const result = applyOp(next, op);
    next = result.section;
    inverse.unshift(result.inverse);
  }
  return { section: next, inverse };
}

/** @param {Section} before @param {ReturnType<typeof applyBatch>} after */
function checkOneUndo(before, after) {
  const undone = applyBatch(after.section, after.inverse);
  assert.deepEqual(undone.section, before, 'one inverse batch restores the before state');
  assert.deepEqual(applyBatch(undone.section, undone.inverse).section, after.section, 'redo restores the after state');
}

test('ranges are inclusive in authored order in either direction, including unplaced children', () => {
  const doc = section();
  assert.deepEqual(selectRange(doc, 'tail', 'media'), ['tail', 'floating', 'lead', 'media']);
  assert.deepEqual(selectRange(doc, 'media', 'tail'), ['tail', 'floating', 'lead', 'media']);
  assert.deepEqual(selectRange(doc, 'floating', 'floating'), ['floating']);
  assert.deepEqual(selectRange(doc, 'missing', 'media'), []);
  assert.deepEqual(selectRange(doc, 'media', 'missing'), []);
});

test('filters combine exact role and field matches, ignore input order and count offline bindings', () => {
  const doc = section();
  const selection = Object.freeze(['note', 'lead', 'tail', 'floating', 'tail', 'missing', 'media']);
  assert.deepEqual(filterSelection(doc, selection), ['tail', 'floating', 'lead', 'media', 'note']);
  assert.deepEqual(filterSelection(doc, selection, { role: 'copy' }), ['tail', 'floating', 'note']);
  assert.deepEqual(filterSelection(doc, selection, { fieldBound: true }), ['tail', 'lead']);
  assert.deepEqual(filterSelection(doc, selection, { role: 'copy', fieldBound: true }), ['tail']);
  assert.deepEqual(filterSelection(doc, selection, { role: 'copy', fieldBound: false }), ['floating', 'note']);
  assert.deepEqual(filterSelection(doc, selection, { field: 'hero.title' }), ['lead']);
  assert.deepEqual(filterSelection(doc, selection, { field: 'hero' }), []);
  assert.deepEqual(filterSelection(doc, selection, { role: 'Copy' }), []);
  assert.deepEqual(filterSelection(doc, [], { fieldBound: true }), []);
  assert.deepEqual(doc, section());
});

test('marquee uses positive overlap and exclusive end lines on the 24-column Web grid', () => {
  const doc = section();
  doc.layout.frames.wide.places.orphan = { area: [3, 9, 4, 10] };
  assert.deepEqual(selectInRect(doc, 'wide', [3, 9, 8, 20]), ['tail', 'lead', 'media']);
  assert.deepEqual(selectInRect(doc, 'wide', [8, 20, 3, 9]), ['tail', 'lead', 'media']);
  assert.deepEqual(selectInRect(doc, 'wide', [7.5, 24.5, 8, 25]), ['tail']);
  assert.deepEqual(selectInRect(doc, 'wide', [7, 25, 8, 26]), []);
  assert.deepEqual(selectInRect(doc, 'wide', [4, 3, 5, 10]), []);
  assert.deepEqual(selectInRect(doc, 'wide', [3, 4, 3, 6]), []);
  assert.deepEqual(selectInRect(doc, 'wide', [3, 4, 9, 4]), []);
  assert.deepEqual(selectInRect(doc, 'wide', [NaN, 3, 9, 10]), []);
  assert.deepEqual(selectInRect(doc, 'missing', [1, 1, 10, 25]), []);
});

test('marquee uses supplied derived boxes only for a frame with no pinned places', () => {
  const doc = section();
  const derived = compactPlaces();
  assert.deepEqual(selectInRect(doc, 'compact', [1, 1, 10, 9]), []);
  assert.deepEqual(selectInRect(doc, 'compact', [1, 1, 10, 9], { derived }), ['tail', 'lead', 'media', 'note']);
  assert.deepEqual(selectInRect(doc, 'wide', [1, 1, 10, 25], { derived }), ['tail', 'lead', 'media']);
  doc.layout.frames.compact.places = {};
  assert.deepEqual(selectInRect(doc, 'compact', [1, 1, 10, 9], { derived }), []);
});

/** @param {PlaceOp[]} ops */
function checkNearEdgeMove(ops) {
  assert.deepEqual(ops, [
    place('tail', [6, 17, 9, 23]),
    place('lead', [1, 1, 3, 8]),
    place('media', [4, 9, 6, 14]),
  ]);
}

test('moves clamp one shared delta and emit one op per changed child in authored order', () => {
  const doc = section();
  checkNearEdgeMove(planBulkMove(doc, 'wide', ids, [-100, -100]));
  checkNearEdgeMove(planBulkMove(doc, 'wide', ['tail', 'media', 'lead'], [-100, -100]));
  assert.deepEqual(planBulkMove(doc, 'wide', ['media', 'lead'], [10, 100]), [
    place('lead', [12, 12, 14, 19]),
    place('media', [15, 20, 17, 25]),
  ]);
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [0, 100]), []);
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [0, 0]), []);
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [0.5, 1]), []);
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [Infinity, 0]), []);
  assert.deepEqual(doc, section());
});

test('alignment keeps each box span and cross-axis position for all four outer edges', () => {
  const doc = section();
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'left'), [
    place('tail', [7, 3, 10, 9]), place('media', [5, 3, 7, 8]),
  ]);
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'right'), [
    place('lead', [2, 18, 4, 25]), place('media', [5, 20, 7, 25]),
  ]);
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'top'), [
    place('tail', [2, 19, 5, 25]), place('media', [2, 11, 4, 16]),
  ]);
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'bottom'), [
    place('lead', [8, 3, 10, 10]), place('media', [8, 11, 10, 16]),
  ]);
  assert.deepEqual(planBulkAlign(doc, 'wide', ['tail', 'tail'], 'left'), []);
  assert.deepEqual(doc, section());
});

test('bulk edits refuse readonly mode and incomplete groups without emitting partial patches', () => {
  const doc = section();
  const derived = compactPlaces();
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [1, -1], { readOnly: true }), []);
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'left', { readOnly: true }), []);
  assert.deepEqual(planBulkMove(doc, 'compact', ids, [1, -1], { readOnly: true, derived }), []);
  assert.deepEqual(planBulkAlign(doc, 'compact', ids, 'left', { readOnly: true, derived }), []);
  assert.deepEqual(selectRange(doc, 'lead', 'media'), ['lead', 'media']);
  for (const selection of [[], ['tail', 'floating'], ['lead', 'orphan']]) {
    assert.deepEqual(planBulkMove(doc, 'wide', selection, [1, -1]), []);
    assert.deepEqual(planBulkAlign(doc, 'wide', selection, 'left'), []);
  }
  assert.deepEqual(planBulkMove(doc, 'missing', ids, [1, -1]), []);
  assert.deepEqual(planBulkAlign(doc, 'compact', ids, 'left'), []);
  doc.layout.frames.wide.places.media.area[3] = 26;
  assert.deepEqual(planBulkMove(doc, 'wide', ids, [1, -1]), []);
  assert.deepEqual(planBulkAlign(doc, 'wide', ids, 'left'), []);
});

test('each forward batch has one exact inverse batch and preserves content and place metadata', () => {
  const doc = section();
  for (const ops of [planBulkMove(doc, 'wide', ids, [-1, -1]), planBulkAlign(doc, 'wide', ids, 'right')]) {
    assert.ok(ops.length > 1);
    const after = applyBatch(doc, ops);
    assert.deepEqual(validateSection(after.section), []);
    assert.deepEqual(after.section.blocks, doc.blocks);
    assert.deepEqual(after.section.layout.relations, doc.layout.relations);
    const { focal, z } = after.section.layout.frames.wide.places.media;
    assert.deepEqual({ focal, z }, { focal: [0.3, 0.8], z: 2 });
    checkOneUndo(doc, after);
  }
  assert.deepEqual(doc, section());
});

test('the first changed member pins a derived frame, preserving unselected boxes until undo unpins', () => {
  const doc = section();
  const derived = compactPlaces();
  const ops = planBulkAlign(doc, 'compact', ids, 'right', { derived });
  assert.deepEqual(ops, [
    { ...place('lead', [2, 6, 4, 9], 'compact'), derived },
    place('media', [4, 4, 6, 9], 'compact'),
  ]);
  assert.notEqual(ops[0].derived, derived);
  assert.notEqual(ops[0].derived.note.area, derived.note.area);
  const after = applyBatch(doc, ops);
  assert.deepEqual(validateSection(after.section), []);
  assert.deepEqual(after.section.layout.frames.compact.places.note, derived.note);
  assert.deepEqual(after.section.layout.frames.wide, doc.layout.frames.wide);
  checkOneUndo(doc, after);
  assert.deepEqual(derived, compactPlaces());
  assert.deepEqual(doc, section());
});

test('planted independent clamps violate the rigid move contract', () => {
  assert.throws(() => checkNearEdgeMove([
    place('tail', [1, 1, 4, 7]), place('lead', [1, 1, 3, 8]), place('media', [1, 1, 3, 6]),
  ]), { code: 'ERR_ASSERTION' });
});

test('a planted split inverse fails the one-undo contract', () => {
  const doc = section();
  const after = applyBatch(doc, planBulkMove(doc, 'wide', ids, [1, -1]));
  assert.throws(() => checkOneUndo(doc, { ...after, inverse: after.inverse.slice(0, 1) }), {
    code: 'ERR_ASSERTION', message: /one inverse batch restores the before state/,
  });
});
