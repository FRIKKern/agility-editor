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

const steps = (count) => Array.from({ length: count }, (_, index) => ({
  label: `Edit ${index + 1}`, actor: 'person', text: false, before: null, after: null,
  ops: [{ op: 'patch-block', id: 'h1', set: { heading: `Heading ${index + 1}` } }],
}));

test('a full browser keeps the newest steps that fit, and a marker when none do', () => {
  const { data, store } = fixture();
  let room = 4000;
  const set = data.set.bind(data);
  data.set = (key, value) => {
    if (value.length > room) throw new DOMException('Full', 'QuotaExceededError');
    return set(key, value);
  };
  const a = draft('page-a', '10');
  const history = { undo: steps(53), redo: [], fields: [] };
  assert.equal(store.save(a, history), undefined, 'some steps were kept');
  const { undo } = store.load(a).history;
  assert.ok(undo.length >= 6 && undo.length < 50, `${undo.length} steps fit`);
  assert.deepEqual(undo.map(({ label }) => label), history.undo.slice(-undo.length).map(({ label }) => label));

  room = 60;
  assert.equal(store.save(a, history), 'full');
  assert.deepEqual(JSON.parse(data.get('agility:standalone-history:v1:page-a')), { rev: '10', lost: true });
  assert.deepEqual(store.load(a), { lost: true });
  assert.equal(data.size, 0, 'the marker says it once');
  room = 0;
  assert.equal(store.save(a, history), 'full');
  assert.equal(data.size, 0, 'no room for the marker either: nothing is left behind');
});

test('blocked storage keeps nothing and says so', () => {
  const store = historyStore(/** @type {Window} */ (/** @type {unknown} */ ({
    get sessionStorage() { throw new DOMException('Denied', 'SecurityError'); },
  })));
  const a = draft('page-a', '10');
  assert.equal(store.save(a, { undo: steps(2), redo: [], fields: [] }), 'blocked');
  assert.deepEqual(store.load(a), {});
});

test('steps kept beside a save come back only for exactly that page at the very next revision', () => {
  const { data, store } = fixture();
  const a = draft('page-a', '10');
  const field = { name: 'title', title: 'Title', type: 'string' };
  const sent = { section: a.section, fields: [field], values: { title: 'Harbour', lead: 'Notes' } };
  const answered = { undo: steps(1), redo: [], fields: [] }, history = { undo: steps(2), redo: [], fields: [] };
  const stored = { ...a, rev: '11', fields: /** @type {any} */ ([{ type: 'string', title: 'Title', name: 'title' }]),
    values: { lead: 'Notes', title: 'Harbour' } };
  const send = () => { store.save(a, answered); store.sending(a, sent, history); };

  send();
  assert.deepEqual(store.load(a).history, answered, 'the save never got there: the steps from before it');
  assert.equal(data.size, 1, 'and the lost edit is given up');
  assert.deepEqual(store.load(stored), { changed: true });
  store.sending(a, sent, history);
  assert.deepEqual(store.load(a), {}, 'no steps from before it, so nothing to say');
  assert.equal(data.size, 0);
  assert.deepEqual(store.load(stored), {}, 'not later either');

  send();
  assert.deepEqual(store.load(stored).history, history, 'the same page, whatever order its keys come in');
  assert.equal(data.size, 1);
  assert.deepEqual(store.load(stored).history, history, 'and again at the next load');

  const section = structuredClone(a.section);
  section.blocks[0].heading = 'Theirs';
  for (const [what, other] of Object.entries({
    'a later revision': { ...stored, rev: '12' }, 'an earlier revision': { ...stored, rev: '9' },
    'no counter': { ...stored, rev: 'b' }, 'other words': { ...stored, section },
    'other fields': { ...stored, fields: [] }, 'other values': { ...stored, values: { title: 'Harbour' } },
  })) {
    send();
    assert.deepEqual(store.load(other), { changed: true }, what);
    assert.equal(data.size, 0, what);
  }
});

test('a full browser keeps the steps it had, and never takes our own save for an outside change', () => {
  const { data, store } = fixture();
  let room = Infinity;
  const set = data.set.bind(data);
  data.set = (key, value) => {
    if (value.length > room) throw new DOMException('Full', 'QuotaExceededError');
    return set(key, value);
  };
  const a = draft('page-a', '10');
  const answered = { undo: steps(1), redo: [], fields: [] };
  store.save(a, answered);
  room = 120;
  const send = () => store.sending(a, a, { undo: steps(2), redo: [], fields: [] });
  send();
  assert.deepEqual(store.load(a).history, answered);
  send();
  assert.deepEqual(store.load({ ...a, rev: '11' }), { lost: true });
  assert.equal(data.size, 0);
});
