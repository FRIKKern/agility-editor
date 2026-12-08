import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyOp } from '../ops/place.js';
import { createStack, HistoryError, PERSON } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';

const TARGET = { sectionId: 's1', blockId: 'b1', field: 'title' };
const makeSection = (id) => ({
  type: 'section', id,
  blocks: ['b1', 'b2'].map((id) => ({ type: 'text', id, title: 'Draft', body: 'line one\nline two' })),
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { b1: { area: [1, 1, 2, 5] } } } },
  },
});
const fresh = () => ({ s1: makeSection('s1'), s2: makeSection('s2') });

/** @type {import('./stack.js').Apply} */
function apply(state, op) {
  if (op.op !== 'set-text') {
    const { section, inverse } = applyOp(state.s1, op);
    return { section: { ...state, s1: section }, inverse };
  }
  const { sectionId, blockId, field, before, after } = op;
  const section = state[sectionId];
  const block = section.blocks.find((block) => block.id === blockId);
  if (!block || !Object.hasOwn(block, field) || block[field] !== before) throw new Error('text edit is stale');
  const blocks = section.blocks.map((item) => item === block ? { ...block, [field]: after } : item);
  return {
    section: { ...state, [sectionId]: { ...section, blocks } },
    inverse: { ...op, before: after, after: before },
  };
}

/** @param {Partial<Parameters<typeof createTypingBatcher>[0]>} [options] */
function setup({ apply: applyEdit = apply, stack = createStack({ apply: applyEdit }), ...options } = {}) {
  const typing = createTypingBatcher({ apply: applyEdit, stack, ...options });
  const write = (state, after, now, target = {}) => {
    const edit = { ...TARGET, ...target };
    const before = state[edit.sectionId].blocks.find((block) => block.id === edit.blockId)[edit.field];
    return typing.update(state, { ...edit, before, after }, now);
  };
  return { stack, typing, write };
}

/** Check every undo and redo closes over the exact states between batches. */
function roundTrip(stack, ...states) {
  assert.equal(stack.steps().length, states.length - 1);
  let state = states.at(-1);
  for (const before of states.slice(0, -1).reverse()) {
    state = stack.undo(state).section;
    assert.deepEqual(state, before);
  }
  assert.equal(stack.undo(state), null);
  for (const after of states.slice(1)) {
    state = stack.redo(state).section;
    assert.deepEqual(state, after);
  }
  assert.equal(stack.redo(state), null);
}

test('rapid typing applies immediately and records one net text inverse', () => {
  const start = fresh(), calls = [];
  const applyAndLog = (section, op) => { calls.push(op); return apply(section, op); };
  const { stack, typing, write } = setup({ apply: applyAndLog });
  stack.select({ section: 's1', ids: ['b2'] });
  const first = write(start, 'Draft a', 0);
  assert.equal(first.s1.blocks[0].title, 'Draft a');
  const second = write(first, 'Draft ab', 600, { actor: PERSON });
  const last = write(second, 'Draft abc', 1200);
  assert.equal(stack.steps().length, 0);
  assert.equal(typing.flush().label, 'Typed');
  assert.equal(typing.flush(), null);
  assert.equal(stack.steps().length, 1);
  calls.length = 0;
  const back = stack.undo(last);
  assert.deepEqual(back.section, start);
  assert.equal(back.selection, undefined);
  assert.deepEqual(calls, [{ op: 'set-text', ...TARGET, actor: PERSON, before: 'Draft abc', after: 'Draft' }]);
  assert.equal(stack.undo(back.section), null);
  const redone = stack.redo(back.section);
  assert.deepEqual(redone.section, last);
  assert.equal(redone.selection, undefined);
});

for (const [reason, time, target, flush] of /** @type {const} */ ([
  ['an idle gap past the window', 601, {}, false],
  ['a new section', 1, { sectionId: 's2' }, false],
  ['a new block', 1, { blockId: 'b2' }, false],
  ['a new field', 1, { field: 'body' }, false],
  ['a new actor', 1, { actor: 'copy-agent' }, false],
  ['an explicit flush', 1, {}, true],
])) {
  test(`typing starts a new batch after ${reason}`, () => {
    const { stack, typing, write } = setup(), start = fresh();
    const first = write(start, 'Draft a', 0);
    if (flush) typing.flush();
    const last = write(first, 'Draft ab', time, target);
    typing.flush();
    assert.deepEqual(stack.steps().map((step) => step.actor), [Object.assign({ actor: PERSON }, target).actor, PERSON]);
    roundTrip(stack, start, first, last);
  });
}

test('inserting a newline splits typing on both sides and an existing newline stays in the batch', () => {
  const { stack, typing, write } = setup({ splitOnNewline: true }), start = fresh();
  const first = write(start, 'Draft a', 0);
  const newline = write(first, 'Draft a\n', 1);
  assert.equal(stack.steps().length, 2);
  const second = write(newline, 'Draft a\nb', 2);
  const last = write(second, 'Draft a\nbc', 3);
  typing.flush();
  roundTrip(stack, start, first, newline, last);
});

test('newline splitting can be disabled', () => {
  const { stack, typing, write } = setup({ splitOnNewline: false }), start = fresh();
  const first = write(start, 'Draft\r\n', 0);
  const last = write(first, 'Draft\r\na', 1);
  typing.flush();
  roundTrip(stack, start, last);
});

test('the character limit splits a net replacement even when its length stays the same', () => {
  const { stack, typing, write } = setup({ maxChars: 2 }), start = fresh();
  const first = write(start, 'Xraft', 0);
  const second = write(first, 'XYaft', 1);
  const third = write(second, 'XYZft', 2);
  const paste = write(third, 'Final', 3);
  assert.equal(typing.flush(), null, 'an oversized edit commits as its own step');
  roundTrip(stack, start, second, third, paste);
});

test('arrangement and selection barriers separate typing on the same field', () => {
  const { stack, typing, write } = setup(), start = fresh();
  const first = write(start, 'Draft a', 0);
  typing.onBarrier();
  const move = { op: 'place', id: 'b1', frame: 'wide', area: [3, 1, 4, 5] };
  const moved = stack.gesture(first, 'Moved a block', [move]).section;
  const second = write(moved, 'Draft ab', 1);
  typing.onBarrier();
  stack.select({ section: 's1', ids: ['b2'] });
  const last = write(second, 'Draft abc', 2);
  typing.flush();
  roundTrip(stack, start, first, moved, second, last);
});

test('typing and backspacing to the start make no step and preserve redo', () => {
  const { stack, typing, write } = setup({ maxChars: 1 }), start = fresh();
  assert.strictEqual(write(start, 'Draft', 0), start);
  const prior = write(start, 'Draftx', 1);
  typing.flush();
  const undone = stack.undo(prior).section;
  const first = write(undone, 'Drafta', 2);
  const last = write(first, 'Draft', 3);
  assert.deepEqual(last, start);
  assert.equal(typing.flush(), null);
  assert.equal(stack.undo(last), null);
  assert.deepEqual(stack.redo(last).section, prior);
});

test('invalid inputs and a refused edit leave the pending burst intact', () => {
  const stack = createStack({ apply });
  for (const options of [null, [], Object.create({ stack, apply }), { stack }, { apply, stack: {} },
    { apply, stack, windowMs: Infinity }, { apply, stack, windowMs: -1 }, { apply, stack, maxChars: 1.5 },
    { apply, stack, splitOnNewline: 'yes' }]) {
    assert.throws(() => createTypingBatcher(/** @type {any} */ (options)), /typing|splitOnNewline/);
  }

  const { typing, write } = setup({ stack }), start = fresh();
  const first = write(start, 'Draft a', 100);
  const valid = { ...TARGET, before: 'Draft a', after: 'Draft ab' };
  const accessor = { ...valid, get after() { assert.fail('an edit accessor ran'); return ''; } };
  for (const edit of [null, [], Object.create(valid), accessor, { ...valid, blockId: '' },
    { ...valid, sectionId: 1 }, { ...valid, field: null }, { ...valid, actor: ' ' },
    { ...valid, before: undefined }, { ...valid, after: {} }]) {
    assert.throws(() => typing.update(first, /** @type {any} */ (edit), 101), TypeError);
  }
  for (const now of [NaN, Infinity, 99]) assert.throws(() => typing.update(first, valid, now), RangeError);
  stack.begin('Arrangement');
  assert.throws(() => typing.update(first, valid, 101), HistoryError);
  assert.equal(stack.commit(), null);
  assert.throws(() => typing.update(first, { ...valid, field: 'missing' }, 1000), /stale/);
  const last = typing.update(first, valid, 102);
  typing.flush();
  roundTrip(stack, start, last);
});

test('typing accepts frozen inputs and keeps no reference to the caller’s edit', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher(Object.freeze({ stack, apply }));
  const start = Object.freeze(fresh());
  Object.freeze(start.s1.blocks[0]);
  Object.freeze(start.s1.blocks);
  Object.freeze(start.s1);
  const first = Object.freeze({ ...TARGET, before: 'Draft', after: 'Draft a' });
  const intermediate = typing.update(start, first, 0);
  const next = Object.assign(Object.create(null), TARGET, { before: 'Draft a', after: 'Draft ab' });
  const last = typing.update(intermediate, next, 1);
  assert.deepEqual({ ...next }, { ...TARGET, before: 'Draft a', after: 'Draft ab' });
  next.before = 'changed';
  next.after = 'also changed';
  typing.flush();
  roundTrip(stack, start, last);
  assert.deepEqual(start, fresh());
  assert.equal(intermediate.s1.blocks[0].title, 'Draft a');
});
