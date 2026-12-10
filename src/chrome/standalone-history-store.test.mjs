import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from '../history/stack.js';
import { createM1Page } from '../model/m1-page.js';
import { applyBlockPatch } from '../ops/patch-block.js';
import { historyStore } from './standalone-history-store.js';

function fixture() {
  const data = new Map();
  const store = historyStore(/** @type {Window} */ (/** @type {unknown} */ ({
    sessionStorage: {
      getItem: (key) => data.get(key),
      setItem: (key, value) => data.set(key, value),
      removeItem: (key) => data.delete(key),
    },
  })));
  return { data, store };
}

const draft = (id, rev) => ({ id, rev, section: createM1Page() });

test('stores fifty entries per side and discards a stale revision only for its draft', () => {
  const { data, store } = fixture();
  const a = draft('page-a', '10');
  const b = draft('page-b', '10');
  const before = { section: a.section.id, ids: ['h1'] };
  const steps = Array.from({ length: 53 }, (_, index) => ({
    label: `Edit ${index + 1}`, actor: 'person', text: false, before, after: null,
    ops: [{ op: 'patch-block', id: 'h1', set: { heading: `Heading ${index + 1}` } }],
  }));
  const history = { undo: steps, redo: steps, fields: [] };
  store.save(a, history);
  store.save(b, history);
  assert.deepEqual(store.load(a).history, { undo: steps.slice(3), redo: steps.slice(3), fields: [] });
  assert.deepEqual(store.load({ ...a, rev: '11' }), { changed: true });
  assert.deepEqual(store.load({ ...a, rev: '11' }), {});
  assert.equal(data.size, 1);
  assert.equal(store.load(b).history.undo.at(-1).label, 'Edit 53');
});

test('preserves private patch inverses for missing and legacy slots', () => {
  const { store } = fixture();
  const head = draft('page-a', '10');
  const before = head.section;
  delete before.blocks[2].caption;
  before.blocks[0].heading = '';
  const history = createStack({ apply: applyBlockPatch });
  const { section } = history.gesture(before, 'Edit words', [
    { op: 'patch-block', id: 'img', set: { caption: 'A triangle' } },
    { op: 'patch-block', id: 'h1', set: { heading: 'Heading' } },
  ]);
  store.save({ ...head, section }, { ...history.snapshot(50), fields: [] });
  const reloaded = createStack({ apply: applyBlockPatch });
  reloaded.restoreSnapshot(store.load({ ...head, section }).history);
  const undone = reloaded.undo(section);
  assert.deepEqual(undone.section, before);
  assert.deepEqual(reloaded.redo(undone.section).section, section);
});

test('a quota error removes the prior revision and malformed entries are ignored', () => {
  const { data, store } = fixture();
  const a = draft('page-a', '10');
  const stack = createStack({ apply: applyBlockPatch });
  stack.gesture(a.section, 'Edit heading', [{ op: 'patch-block', id: 'h1', set: { heading: 'New heading' } }]);
  const history = { ...stack.snapshot(50), fields: [] };
  store.save(a, history);
  const [key] = data.keys();
  data.set(key, JSON.stringify({ rev: a.rev, undo: [null], redo: [], fields: [] }));
  assert.deepEqual(store.load(a), {});
  assert.equal(data.size, 0);

  store.save(a, history);
  data.set = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  store.save({ ...a, rev: '11' }, history);
  assert.equal(data.size, 0);
});
