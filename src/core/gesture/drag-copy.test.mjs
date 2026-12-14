// dropCopies with recording effects: copy and place are injected, so the test reads every call they get.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot } from '../../geometry/snapshot.js';
import { startDrag, updateDrag, dropDragOps } from './drag.js';
import { dropCopies, DRAG_COPY_LABEL } from './drag-copy.js';

/** Runs fn with effects that record their calls; a copy's id is the block's id, the suffix and "c". */
function run(fn, sid, moves) {
  const calls = [];
  const copy = (id, suffix) => { calls.push(['copy', id, suffix]); return `${id}${suffix}c`; };
  const place = (id, area) => { calls.push(['place', id, area]); };
  return { selection: fn(sid, moves, { copy, place }), calls };
}

/** @type {[string, string, { id: string, target: number[] | null }[], object][]} what, sid, moves, want */
const CASES = [
  ['one block: its copy lands at the target and is selected', 's1', [{ id: 'a', target: [1, 2, 3, 4] }], {
    selection: { sid: 's1', bid: 'ac' },
    calls: [['copy', 'a', ''], ['place', 'ac', [1, 2, 3, 4]]],
  }],
  ['one block with no target: copied, not placed', 's1', [{ id: 'a', target: null }], {
    selection: { sid: 's1', bid: 'ac' },
    calls: [['copy', 'a', '']],
  }],
  ['a group: each copy gets its own suffix, the held block first', 's2', [
    { id: 'a', target: [1, 1, 2, 3] }, { id: 'b', target: null }, { id: 'c', target: [3, 1, 4, 3] },
  ], {
    selection: { sid: 's2', bid: 'a-0c', more: ['b-1c', 'c-2c'] },
    calls: [['copy', 'a', '-0'], ['place', 'a-0c', [1, 1, 2, 3]], ['copy', 'b', '-1'], ['copy', 'c', '-2'],
      ['place', 'c-2c', [3, 1, 4, 3]]],
  }],
];

const failing = (fn) => CASES.filter(([, sid, moves, want]) => {
  try { assert.deepEqual(run(fn, sid, moves), want); return false; } catch { return true; }
}).map(([what]) => what);

for (const [what, sid, moves, want] of CASES)
  test(`dropCopies: ${what}`, () => assert.deepEqual(run(dropCopies, sid, moves), want));

test('one block has no more key', () => {
  assert.ok(!('more' in run(dropCopies, 's1', [{ id: 'a', target: null }]).selection));
});

test('the history label names the gesture', () => assert.equal(DRAG_COPY_LABEL, 'Duplicated a block by dragging'));

test('a broken twin that places a copy with no target fails a case', () => {
  const twin = (sid, moves, { copy, place }) => {
    const ids = moves.map(({ id, target }, n) => {
      const cid = copy(id, moves.length > 1 ? `-${n}` : '');
      place(cid, target);
      return cid;
    });
    return { sid, bid: ids[0], ...(ids.length > 1 && { more: ids.slice(1) }) };
  };
  assert.deepEqual(failing(dropCopies), []);
  assert.ok(failing(twin).includes('one block with no target: copied, not placed'), 'the twin passed every case');
});

test('copying a derived group preserves focal points and relative stacking and avoids existing ids', () => {
  /** @type {import('../../model/types.js').Section} */
  const section = {
    type: 'section', id: 's', blocks: ['a', 'b', 'a-copy'].map(id => ({ id, type: 'figure' })),
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true }, compact: { cols: 8 } } },
  };
  /** @type {Record<string, import('../../model/types.js').Place>} */
  const derived = {
    a: { area: [1, 1, 4, 5], z: 3, focal: [0.2, 0.7] },
    b: { area: [2, 2, 5, 6] },
    'a-copy': { area: [6, 1, 9, 5], z: 7 },
  };
  const grid = snapshot({ left: 0, cols: Array(8).fill(30), rows: Array(8).fill(30) });
  const start = startDrag(section, 'compact', ['a', 'b'], { x: 0, y: 0, alt: true }, grid, { derived });
  assert.deepEqual(dropDragOps(section, start), []);
  const ops = dropDragOps(section, updateDrag(start, { x: 30, y: 0 }));
  const common = { op: 'place', section: 's', frame: 'compact' };
  assert.deepEqual(ops[1], { ...common, id: 'a-copy-2', area: [1, 2, 4, 6], z: 9, focal: [0.2, 0.7], derived });
  assert.deepEqual(ops[3], { ...common, id: 'b-copy', area: [2, 3, 5, 7], z: 8 });
});
