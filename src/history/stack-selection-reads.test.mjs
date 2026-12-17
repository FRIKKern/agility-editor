// Selections handed to the history are read as own data and copied before anything changes: a revoked proxy, a
// getter, a hole or a stray id type in one is refused as a HistoryError, with no gesture closed or left open, and no
// entry moved between the stacks. A snapshot replaces both stacks whole, however long its lists are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStack, HistoryError, PERSON } from './stack.js';
import { coalesceTyping } from './batch.js';

const apply = (/** @type {any} */ section, /** @type {any} */ op) => ({ section: section + op, inverse: -op });
const SEL = { section: 's1', ids: ['a'] };
const revoked = () => { const r = Proxy.revocable({}, {}); r.revoke(); return r.proxy; };

/** Selections the history must refuse; built fresh, so a getter's count starts at zero. */
function hostile() {
  const seen = { getter: 0 };
  const list = /** @type {any[]} */ ([
    revoked(),
    { section: 's1', ids: revoked() },
    { section: 's1', get ids() { seen.getter++; return ['a']; } },
    { section: 's1', ids: ['a', , 'b'] },
    { section: 's1', ids: [1] },
    { section: 7, ids: [] },
    ['s1'],
  ]);
  return { list, seen };
}

/** @param {any} before @param {any} after */
const entry = (before, after) => ({ label: 'one', actor: PERSON, text: false, before, after, ops: [-1] });

test('restoreSnapshot refuses a hostile selection in an entry before either stack changes', () => {
  const { list, seen } = hostile();
  const h = createStack({ apply });
  h.gesture(0, 'kept', [5]);
  for (const bad of list) {
    assert.throws(() => h.restoreSnapshot({ undo: [entry(bad, null)], redo: [] }), HistoryError);
    assert.throws(() => h.restoreSnapshot({ undo: [], redo: [entry(null, bad)] }), HistoryError);
    assert.deepEqual(h.names('undo'), ['kept']);
    assert.deepEqual(h.names('redo'), []);
  }
  assert.equal(seen.getter, 0);
  const proto = Object.assign(Object.create({ ids: ['forged'] }), { section: 's1' });
  assert.throws(() => h.restoreSnapshot({ undo: [entry(proto, null)], redo: [] }), HistoryError);
  assert.equal(h.undo(5)?.label, 'kept');
});

test('a restored selection is a copy: undo and redo bring back own data, never the caller’s object', () => {
  const before = { section: 's1', ids: ['a'] };
  const h = createStack({ apply });
  h.restoreSnapshot({ undo: [entry(before, SEL)], redo: [] });
  before.ids.push('later');
  assert.deepEqual(h.undo(1), { section: 0, selection: SEL, label: 'one', actor: PERSON });
});

test('commit refuses a hostile selection and keeps its gesture open to close properly', () => {
  const { list, seen } = hostile();
  const h = createStack({ apply });
  h.begin('typed');
  h.record(-1);
  for (const bad of list) {
    assert.throws(() => h.commit({ selection: bad }), HistoryError);
    assert.equal(h.isOpen(), true);
  }
  assert.deepEqual(h.commit({ selection: SEL }), { label: 'typed', actor: PERSON, before: null, after: SEL });
  assert.equal(seen.getter, 0);
});

test('begin, gesture, select and typing refuse a hostile selection before anything runs or changes', () => {
  const { list, seen } = hostile();
  const h = createStack({ apply });
  h.select(SEL);
  let applied = 0;
  const counted = createStack({ apply: (s, op) => (applied++, apply(s, op)) });
  for (const bad of list) {
    assert.throws(() => h.begin('x', { selection: bad }), HistoryError);
    assert.throws(() => counted.gesture(0, 'x', [1], { before: bad }), HistoryError);
    assert.throws(() => counted.gesture(0, 'x', [1], { after: bad }), HistoryError);
    assert.throws(() => h.select(bad), HistoryError);
  }
  assert.equal(applied, 0);
  assert.equal(h.isOpen() || counted.isOpen(), false);
  assert.equal(counted.steps().length, 0);
  assert.deepEqual(h.gesture(0, 'moved', [1]).step?.before, SEL);
  const typing = coalesceTyping(h, { apply });
  for (const bad of list) {
    assert.throws(() => typing.update(0, 1, { blockId: 'b', field: 'f', at: 0, selection: bad }), HistoryError);
    assert.throws(() => typing.select(bad), HistoryError);
  }
  assert.equal(h.isOpen(), false);
  assert.equal(seen.getter, 0);
});

test('restoreSnapshot replaces both stacks whole, even with a list too long to spread', () => {
  const h = createStack({ apply });
  h.gesture(0, 'kept', [5]);
  const redo = Array.from({ length: 150_000 }, () => entry(null, null));
  h.restoreSnapshot({ undo: [entry(SEL, SEL)], redo });
  assert.equal(h.steps('undo').length, 1);
  assert.equal(h.steps('redo').length, 150_000);
  const back = h.checkpoint();
  h.restoreSnapshot({ undo: [], redo: [] });
  back();
  assert.equal(h.steps('redo').length, 150_000);
});
