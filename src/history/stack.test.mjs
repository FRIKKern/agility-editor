// The undo history on synthetic sections: one gesture of three ops is one undo step that redoes to the same section,
// its label and selections come back with undo and redo, an agent's step keeps its actor, and calls out of order or a
// refused op leave the stacks as they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack, HistoryError, PERSON } from './stack.js';
import { applyOp, OpRefused } from '../ops/place.js';

/** @returns {any} */
const fresh = () => ({
  type: 'section', id: 's1',
  blocks: [{ type: 'heading', id: 'h1' }, { type: 'image', id: 'img' }, { type: 'text', id: 'p1' }],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: {
        h1: { area: [1, 2, 5, 16], z: 1 }, img: { area: [1, 14, 12, 25], z: 0 } } },
      compact: { cols: 8 },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
});

const DERIVED = { h1: { area: [1, 1, 5, 9] }, img: { area: [5, 1, 16, 9] }, p1: { area: [16, 1, 17, 9] } };
/** @type {any[]} */
const THREE = [
  { op: 'place', frame: 'wide', id: 'img', area: [2, 10, 9, 25], z: 3 },
  { op: 'relate', relation: { rel: 'align', edge: 'top', blocks: ['h1', 'img'] } },
  { op: 'pin-frame', frame: 'compact', pin: { by: 'owner', reason: 'image first' }, places: DERIVED },
];
const IMG = { section: 's1', ids: ['img'] };
const BOTH = { section: 's1', ids: ['h1', 'img'] };

test('a three-op gesture undoes in one step and redoes to the same section', () => {
  const start = fresh(), frozen = JSON.stringify(start), h = createStack();
  h.begin('Moved img and pinned compact');
  let s = start;
  for (const op of THREE) {
    const r = applyOp(s, op);
    s = r.section;
    h.record(r.inverse);
  }
  const step = h.commit();
  assert.equal(step.label, 'Moved img and pinned compact');
  assert.equal(h.steps().length, 1, 'three ops are one step');
  const after = s, back = h.undo(after);
  assert.deepEqual(back.section, start, 'one undo reaches the before state');
  assert.equal(JSON.stringify(start), frozen, 'the sections passed in are not changed');
  assert.equal(h.undo(back.section), null, 'nothing is left to undo');
  const again = h.redo(back.section);
  assert.deepEqual(again.section, after, 'redo returns the after state');
  assert.deepEqual(h.undo(again.section).section, start, 'and undo works again after a redo');
});

test('labels and selection come back with undo and redo', () => {
  const h = createStack();
  h.select(IMG);
  const one = h.gesture(fresh(), 'Moved img', [THREE[0]], { after: BOTH });
  const two = h.gesture(one.section, '', [THREE[1]], { after: null });
  assert.equal(h.title(), 'Undo');
  assert.deepEqual(h.names(), ['Edit', 'Moved img']);
  const u2 = h.undo(two.section);
  assert.deepEqual(u2.selection, BOTH, 'the before of a step is the after of the one before it');
  assert.equal(h.title(), 'Undo Moved img');
  const u1 = h.undo(u2.section);
  assert.equal(u1.label, 'Moved img');
  assert.deepEqual(u1.selection, IMG);
  assert.deepEqual(u1.section, fresh());
  assert.equal(h.title('redo'), 'Redo Moved img');
  assert.equal(h.title(), 'Undo');
  const r1 = h.redo(u1.section);
  assert.deepEqual(r1.selection, BOTH);
  assert.equal(h.redo(r1.section).selection, null, 'a step made with nothing selected leaves nothing selected');
});

test('an agent-labelled entry keeps its actor through undo and redo', () => {
  const h = createStack();
  const a = h.gesture(fresh(), 'Moved img', [THREE[0]]);
  const b = h.gesture(a.section, 'Aligned the hero', [THREE[1]], { actor: 'copy-agent' });
  assert.equal(b.step.actor, 'copy-agent');
  assert.deepEqual(h.steps().map((x) => x.actor), ['copy-agent', PERSON]);
  const u = h.undo(b.section);
  assert.equal(u.actor, 'copy-agent');
  assert.equal(h.steps('redo')[0].actor, 'copy-agent');
  assert.equal(h.redo(u.section).actor, 'copy-agent');
});

test('a refused op ends its gesture with no step and no change', () => {
  const h = createStack(), start = fresh();
  const bad = { op: 'place', frame: 'wide', id: 'h1', area: [1, 20, 5, 30] };
  assert.throws(() => h.gesture(start, 'Moved twice', [THREE[0], bad]), OpRefused);
  assert.equal(h.isOpen(), false);
  assert.deepEqual(h.steps(), []);
  assert.deepEqual(start, fresh());
});

test('a new step empties redo, an empty gesture makes none, and the oldest drops past the limit', () => {
  const h = createStack({ apply: (s, n) => ({ section: s + n, inverse: -n }), limit: 2 });
  let s = h.gesture(0, 'one', [1]).section;
  s = h.gesture(s, 'two', [2, 3]).section;
  s = h.gesture(s, 'three', [4]).section;
  assert.deepEqual(h.names(), ['three', 'two']);
  assert.equal(h.gesture(s, 'nothing', []).step, null);
  s = h.undo(s).section;
  assert.equal(s, 6);
  s = h.gesture(s, 'four', [10]).section;
  assert.deepEqual(h.steps('redo'), []);
  assert.deepEqual(h.names(), ['four', 'two']);
  assert.equal(h.undo(h.undo(s).section).section, 1);
});

test('a text step brings no selection back on undo or redo', () => {
  const h = createStack({ apply: (s, n) => ({ section: s + n, inverse: -n }) });
  const t = h.gesture(0, 'Typed', [5], { before: IMG, after: IMG, text: true });
  const u = h.undo(t.section);
  assert.equal(u.selection, undefined);
  assert.equal(h.redo(u.section).selection, undefined);
});

test('calls out of order throw, and a step must name its actor', () => {
  const h = createStack();
  for (const call of [() => h.record({}), () => h.commit(), () => h.begin('x', { actor: '' })])
    assert.throws(call, HistoryError);
  h.begin('one');
  for (const call of [() => h.begin('two'), () => h.undo(fresh())]) assert.throws(call, HistoryError);
});
