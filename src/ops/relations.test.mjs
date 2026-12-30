import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingOrder, validateSection } from '../model/place.js';
import { applyOp } from './place.js';
import { planRelationRepair, suggestRelations } from './relations.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Relation} Relation */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */

/** @param {Relation['edge']} edge @param {string[]} blocks @returns {Relation} */
const align = (edge, ...blocks) => ({ rel: 'align', edge, blocks });
/** @param {string} block @returns {Relation} */
const lead = (block) => ({ rel: 'lead', block });

/** @param {Record<string, Place>} places @param {Relation[]} [relations] @returns {Section} */
function section(places, relations = []) {
  return {
    type: 'section', id: 's1',
    blocks: Object.keys(places).map((id) => ({ type: 'text', id })),
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 8, ref: true, places }, compact: { cols: 6 } },
      relations,
    },
  };
}

/** @param {Section} before @param {PlaceOp[]} ops */
function applyBatch(before, ops) {
  let next = before;
  const inverses = [];
  for (const op of ops) {
    const result = applyOp(next, op);
    next = result.section;
    inverses.unshift(result.inverse);
  }
  assert.deepEqual(readingOrder(next), readingOrder(before));
  assert.deepEqual(validateSection(next), []);
  return {
    next,
    undo: () => inverses.reduce((state, inverse) => applyOp(state, inverse).section, next),
  };
}

test('offers shared edges and a lead as explicit candidates in stable order', () => {
  const before = section({
    b: { area: [1, 4, 3, 6] },
    a: { area: [1, 1, 3, 3] },
    c: { area: [4, 1, 6, 3] },
  });
  before.blocks.push({ id: 'loose', type: 'text' });
  const wide = before.layout.frames.wide;
  const saved = structuredClone(before);
  const expected = [
    align('top', 'b', 'a'), align('bottom', 'b', 'a'), align('left', 'a', 'c'), align('right', 'a', 'c'), lead('a'),
  ];
  assert.deepEqual(suggestRelations(before, 'wide'), expected);
  assert.deepEqual(suggestRelations(before, wide), expected);
  assert.deepEqual(before, saved);
  assert.deepEqual(planRelationRepair(before, 'wide'), []);
  const accepted = applyOp(before, { op: 'relate', relation: expected[0] }).section;
  assert.deepEqual(suggestRelations(accepted, wide), expected.slice(1));
  assert.deepEqual(accepted.layout.relations, [expected[0]]);
});

test('keeps the largest aligned group and moves only the dissenting place', () => {
  const before = section({
    a: { area: [1, 1, 3, 3] },
    b: { area: [3, 4, 5, 6] },
    c: { area: [3, 7, 6, 9] },
  }, [align('top', 'a', 'b', 'c')]);
  const saved = structuredClone(before);
  const ops = planRelationRepair(before, 'wide');
  assert.deepEqual(ops, [{ op: 'place', section: 's1', frame: 'wide', id: 'a', area: [3, 1, 5, 3] }]);
  assert.deepEqual(planRelationRepair(before, before.layout.frames.wide), ops);
  const { next, undo } = applyBatch(before, ops);
  assert.deepEqual(planRelationRepair(next, 'wide'), []);
  assert.deepEqual(before, saved);
  assert.deepEqual(undo(), saved);
});

test('repairs intersecting groups with one place op and keeps focal and z', () => {
  const before = section({
    a: { area: [1, 1, 3, 4] },
    b: { area: [2, 3, 4, 6], focal: [0.2, 0.6], z: 2 },
    c: { area: [5, 4, 7, 5] },
  }, [align('top', 'b', 'a'), align('right', 'b', 'c')]);
  const ops = planRelationRepair(before, 'wide');
  assert.deepEqual(ops.map(({ id, area }) => [id, area]), [['b', [1, 2, 3, 5]]]);
  const { next, undo } = applyBatch(before, ops);
  assert.deepEqual(next.layout.frames.wide.places.b, { area: [1, 2, 3, 5], focal: [0.2, 0.6], z: 2 });
  assert.deepEqual(planRelationRepair(next, 'wide'), []);
  assert.deepEqual(undo(), before);
  const reversed = structuredClone(before);
  reversed.layout.relations.reverse();
  assert.deepEqual(planRelationRepair(reversed, 'wide'), ops);
});

test('returns no partial batch when a relation cannot be repaired in visual order', () => {
  const before = section({
    a: { area: [4, 2, 5, 4] },
    b: { area: [1, 1, 3, 3] },
  }, [align('top', 'a', 'b'), align('left', 'a', 'b')]);
  assert.deepEqual(planRelationRepair(before, 'wide'), []);
  before.layout.relations.pop();
  assert.equal(planRelationRepair(before, 'wide').length, 1);
});

test('an unpinned frame pins the resolved places with the first op and reverses as one batch', () => {
  const before = section({
    a: { area: [1, 1, 3, 3] },
    b: { area: [1, 4, 3, 6] },
    c: { area: [3, 1, 4, 3] },
    d: { area: [8, 1, 9, 3] },
  }, [align('top', 'a', 'b', 'c')]);
  /** @type {Record<string, Place>} */
  const derived = {
    a: { area: [1, 1, 3, 3] },
    b: { area: [3, 3, 5, 5], z: 1 },
    c: { area: [5, 5, 6, 7] },
    d: { area: [8, 1, 9, 3], focal: [0.5, 0.8] },
  };
  const saved = structuredClone(derived);
  assert.deepEqual(planRelationRepair(before, 'compact'), []);
  const ops = planRelationRepair(before, 'compact', { derived });
  assert.equal(ops.length, 2);
  assert.deepEqual(ops[0].derived, saved);
  assert.notEqual(ops[0].derived, derived);
  assert.equal(ops[1].derived, undefined);
  const { next, undo } = applyBatch(before, ops);
  assert.deepEqual(next.layout.frames.compact.places.d, saved.d);
  assert.deepEqual(planRelationRepair(next, 'compact'), []);
  assert.deepEqual(undo(), before);
  assert.deepEqual(derived, saved);
});
