import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOp, OpRefused } from '../ops/place.js';
import { coalesceTyping, createBatch, runTransaction } from './batch.js';
import { createStack, PERSON } from './stack.js';

const BEFORE = { section: 's1', ids: ['b1'] };
const AFTER = { section: 's1', ids: ['b1', 'b2'] };

/** @returns {import('../model/types.js').Section} */
function arranged() {
  return {
    type: 'section', id: 's1',
    blocks: [{ type: 'heading', id: 'b1' }, { type: 'text', id: 'b2' }],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 8, ref: true, places: { b1: { area: [1, 1, 2, 5] } } } },
      relations: [],
    },
  };
}

/** @type {import('../ops/place.js').ArrangeOp[]} */
const MOVES = [
  { op: 'place', frame: 'wide', id: 'b1', area: [2, 1, 3, 5] },
  { op: 'place', frame: 'wide', id: 'b1', area: [3, 2, 4, 6] },
];
const BAD_MOVE = { op: 'place', frame: 'wide', id: 'b1', area: [1, 2, 4, 10] };

test('a transaction undoes and redoes dependent ops as one step', () => {
  const history = createStack();
  const start = arranged();
  const result = runTransaction(history, start, 'Moved block', MOVES, { before: BEFORE, after: AFTER });
  assert.deepEqual(result.section, applyOp(applyOp(start, MOVES[0]).section, MOVES[1]).section);
  assert.deepEqual(history.steps(), [result.step]);

  const undone = history.undo(result.section);
  assert.deepEqual(undone.section, arranged());
  assert.deepEqual(undone.selection, BEFORE);
  assert.equal(history.undo(undone.section), null);
  const redone = history.redo(undone.section);
  assert.deepEqual(redone.section, result.section);
  assert.deepEqual(redone.selection, AFTER);
  assert.equal(history.redo(redone.section), null);
  assert.deepEqual(start, arranged());
});

test('a refused op rolls back earlier ops and preserves both history sides and selection', () => {
  const history = createStack();
  const start = arranged();
  const one = runTransaction(history, start, 'First move', [MOVES[0]], { after: BEFORE });
  const two = runTransaction(history, one.section, 'Second move', [MOVES[1]]);
  const base = history.undo(two.section).section;
  const snapshot = structuredClone(base);
  const undo = history.steps();
  const redo = history.steps('redo');

  assert.throws(() => runTransaction(history, base, 'Refused move', [MOVES[1], BAD_MOVE], {
    before: null, after: AFTER,
  }), OpRefused);

  assert.deepEqual(base, snapshot);
  assert.deepEqual(history.steps(), undo);
  assert.deepEqual(history.steps('redo'), redo);
  assert.equal(history.isOpen(), false);
  assert.deepEqual(history.redo(base).section, two.section);
  assert.deepEqual(runTransaction(history, two.section, 'Retry', [MOVES[0]]).step.before, BEFORE);
});

test('a batch stages ops until commit and an empty batch leaves redo available', () => {
  const history = createStack();
  const start = arranged();
  const batch = createBatch(history, start, 'Moved block');
  batch.add(MOVES[0]).add(MOVES[1]);
  assert.deepEqual(start, arranged());
  assert.deepEqual(history.steps(), []);
  const done = batch.commit();
  assert.equal(history.steps().length, 1);
  assert.throws(() => batch.commit(), /closed/);
  const undone = history.undo(done.section);
  assert.deepEqual(undone.section, start);
  assert.deepEqual(createBatch(history, undone.section, 'Empty').commit(), { section: undone.section, step: null });
  assert.deepEqual(history.redo(undone.section).section, done.section);
});

/** @typedef {import('./batch.js').TypingEdit & { value: string }} TextEdit */

const textSection = () => ({ b1: { title: '', body: '' }, b2: { title: '' } });
/** @param {string} value @param {number} at @param {Partial<TextEdit>} [options] @returns {TextEdit} */
const edit = (value, at, options = {}) => ({ blockId: 'b1', field: 'title', value, at, ...options });

function typingHistory() {
  const apply = (section, op) => {
    const { blockId, field, value } = op;
    const block = section[blockId];
    if (!Object.hasOwn(block, field)) throw new Error('unknown field');
    return {
      section: { ...section, [blockId]: { ...block, [field]: value } },
      inverse: { blockId, field, value: block[field] },
    };
  };

  const history = createStack({ apply });
  const typing = coalesceTyping(history, { apply, windowMs: 100 });
  /** @param {ReturnType<typeof textSection>} section @param {TextEdit} edit */
  const update = (section, { at, actor, selection, ...op }) =>
    typing.update(section, op, { blockId: op.blockId, field: op.field, actor, at, selection });
  return { history, typing, update };
}

test('typing applies immediately and undo groups successive edits by the gap from the last edit', () => {
  const { history, typing, update } = typingHistory();
  const start = textSection();
  typing.select(BEFORE);
  const first = update(start, edit('a', 0));
  assert.equal(first.b1.title, 'a');
  const second = update(first, edit('ab', 99, { actor: PERSON, selection: structuredClone(BEFORE) }));
  const last = update(second, edit('abc', 198));
  const undone = typing.undo(last);
  assert.deepEqual(undone.section, start);
  assert.equal(undone.selection, undefined);
  assert.equal(undone.actor, PERSON);
  assert.equal(history.undo(undone.section), null);
  const redone = typing.redo(undone.section);
  assert.deepEqual(redone.section, last);
  assert.equal(redone.selection, undefined);
  assert.deepEqual(start, textSection());
});

const boundaries = [
  { reason: 'an explicit flush', before: (typing) => typing.flush() },
  { reason: 'a different actor', options: { actor: 'editor-b' } },
  { reason: 'a different block', options: { blockId: 'b2' } },
  { reason: 'a different field', options: { field: 'body' } },
  { reason: 'a different selection on the edit', options: { selection: AFTER } },
  { reason: 'a selection change between edits', before: (typing) => {
    typing.select(AFTER);
    typing.select(BEFORE);
  } },
  { reason: 'the timeout', at: 120 },
  { reason: 'a clock moving backward', at: 19 },
];

for (const { reason, before, options, at = 40 } of boundaries) {
  test(`typing starts a new undo step after ${reason}`, () => {
    const { history, typing, update } = typingHistory();
    const start = textSection();
    typing.select(BEFORE);
    const first = update(start, edit('a', 20));
    before?.(typing);
    const last = update(first, edit('b', at, options));
    const undone = typing.undo(last);
    assert.deepEqual(undone.section, first);
    assert.equal(undone.actor, options?.actor ?? PERSON);
    assert.deepEqual(typing.undo(undone.section).section, start);
    assert.equal(history.undo(start), null);
    assert.deepEqual(typing.redo(typing.redo(start).section).section, last);
  });
}

test('a refused typing update leaves the previous run eligible to continue', () => {
  const { history, typing, update } = typingHistory();
  const start = textSection();
  const first = update(start, edit('a', 0));
  assert.throws(() => update(first, edit('x', 20, { field: 'missing', actor: 'editor-b' })), /unknown field/);
  assert.deepEqual(first, { ...start, b1: { title: 'a', body: '' } });
  const last = update(first, edit('ab', 40));
  const undone = typing.undo(last);
  assert.deepEqual(undone.section, start);
  assert.equal(history.undo(start), null);
  assert.deepEqual(typing.redo(start).section, last);
});

test('editing after typing undo starts a fresh run and invalidates redo on flush', () => {
  const { history, typing, update } = typingHistory();
  const start = textSection();
  const first = update(start, edit('a', 0));
  const undone = typing.undo(first);
  const second = update(undone.section, edit('b', 20));
  assert.equal(typing.redo(second), null);
  assert.equal(history.steps().length, 1);
  assert.deepEqual(typing.undo(second).section, start);
});
