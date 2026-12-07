import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectSectionWithDoc } from '../model/binding.js';
import { applyBindingOp } from '../ops/binding.js';
import { createSurfaceReplay, verifyTasteRollback } from './surface-replay.js';

/** @returns {Parameters<typeof createSurfaceReplay>[1]} */
const source = () => ({
  sections: [{ id: 'main', type: 'section', blocks: [
    { id: 'lead', type: 'heading', heading: 'Local title', binding: { field: 'story.title', mode: 'text' } },
    { id: 'note', type: 'paragraph', text: 'Opening paragraph', intent: { boundFieldRefs: ['byline'] } },
    { id: 'deck', type: 'cards', items: [
      { type: 'paragraph', text: 'Local summary', binding: { field: 'story.summary', fallback: 'Summary' } },
    ] },
  ] }],
  doc: { story: { title: 'First draft', summary: 'Introduction' }, byline: 'Editorial', count: 3 },
  schema: { type: 'page', fields: [
    { name: 'story.title', title: 'Title', type: 'string' },
    { name: 'story.summary', title: 'Summary', type: 'text' },
    { name: 'byline', title: 'Byline', type: 'string' },
    { name: 'count', title: 'Count', type: 'number' },
  ] },
});

/** @param {string} ifRev @param {string} rev */
const fence = (ifRev, rev) => ({ ifRev, rev });
const change = (canonical = source()) => ({ kind: /** @type {const} */ ('canonical'), canonical });
/** @param {import('./surface-replay.js').Surface} surface @param {Record<string, unknown> | null} taste */
const tasteEdit = (surface, taste) => ({ kind: /** @type {const} */ ('taste'), surface, taste });
const start = () => createSurfaceReplay('start', source());
const none = { surfaces: [], bindings: [] };
const shared = (...bindings) => ({ surfaces: ['web', 'email', 'tui'], bindings });

test('replays the initial checkpoint', () => {
  const timeline = start();
  assert.deepEqual(timeline.replay(), {
    rev: 'start', prevRev: null, entry: null, canonical: source(),
    taste: { web: null, email: null, tui: null }, invalidated: none,
  });
  assert.equal(timeline.replay('missing'), null);
});

test('a binding op result invalidates its nested document path', () => {
  const canonical = source();
  const { section, doc, schema } = applyBindingOp({ ...canonical, section: canonical.sections[0] }, {
    op: 'set-bound-value', id: 'lead', value: 'New draft title',
  }).state;
  const timeline = start();
  const next = timeline.record(change({ sections: [section], doc, schema }), fence('start', 'bound'));
  assert.deepEqual(next.invalidated, shared('doc.story.title'));
  assert.equal(projectSectionWithDoc(next.canonical.sections[0], next.canonical.doc).blocks[0].heading,
    'New draft title');
  const undone = timeline.undo(fence('bound', 'undone'));
  assert.deepEqual(undone.canonical, canonical);
});

test('binding invalidations deduplicate and sort nested and intent references', () => {
  const timeline = start();
  const edit = change();
  edit.canonical.doc.story = { title: 'Next', summary: 'Overview' };
  edit.canonical.doc.byline = 'Staff';
  edit.canonical.doc.count = 4;
  edit.canonical.sections[0].blocks.push({ id: 'repeat', type: 'heading', binding: { field: 'story.title' } });
  const row = timeline.record(edit, { ...fence('start', 'fields'), actor: 'agent', label: 'Updated fields' });
  assert.deepEqual(row.entry, { kind: 'edit', actor: 'agent', label: 'Updated fields', edits: [edit] });
  assert.deepEqual(row.invalidated, shared('doc.byline', 'doc.story.summary', 'doc.story.title'));
});

test('retargeting, fallback changes and detaching invalidate bindings', () => {
  const timeline = start();
  const edit = change();
  edit.canonical.sections[0].blocks[0].binding.field = 'story.summary';
  edit.canonical.sections[0].blocks[1].binding = { field: 'byline', fallback: 'Staff' };
  const row = timeline.record(edit, fence('start', 'retargeted'));
  assert.deepEqual(row.invalidated, shared('doc.byline', 'doc.story.summary', 'doc.story.title'));
  edit.canonical.sections[0].blocks[1].binding.fallback = 'Desk';
  const fallback = timeline.record(edit, fence('retargeted', 'fallback'));
  assert.deepEqual(fallback.invalidated, shared('doc.byline'));
  delete edit.canonical.sections[0].blocks[1].binding;
  assert.deepEqual(timeline.record(edit, fence('fallback', 'detached')).invalidated, fallback.invalidated);
});

test('schema edits affect bound fields, while prose and block order affect surfaces', () => {
  const timeline = start();
  const edit = change();
  edit.canonical.schema.fields[1].title = 'Overview';
  const row = timeline.record(edit, fence('start', 'schema'));
  assert.deepEqual(row.invalidated, shared('doc.story.summary'));
  edit.canonical.sections[0].blocks[1].text = 'A new opening';
  edit.canonical.sections[0].blocks.reverse();
  assert.deepEqual(timeline.record(edit, fence('schema', 'order')).invalidated, shared());
});

test('taste edits invalidate one surface on edit, undo and redo', () => {
  for (const surface of /** @type {const} */ (['web', 'email', 'tui'])) {
    const timeline = start();
    const edit = timeline.record(tasteEdit(surface, { spacing: 2 }), fence('start', 'taste'));
    const undone = timeline.undo(fence('taste', 'undo'));
    const redone = timeline.redo(fence('undo', 'redo'));
    for (const point of [edit, undone, redone]) {
      assert.deepEqual(point.invalidated, { surfaces: [surface], bindings: [] });
      assert.deepEqual(point.canonical, source());
    }
    assert.deepEqual(undone.taste, timeline.replay('start').taste);
  }
});

test('rollback preserves later prose, field values and sibling overlays', () => {
  const timeline = start();
  const first = timeline.record(tasteEdit('email', { spacing: 1 }), fence('start', 'first'));
  timeline.record(tasteEdit('email', { spacing: 3 }), fence('first', 'second'));
  const edit = change();
  edit.canonical.doc.story = { title: 'Latest title', summary: 'Latest summary' };
  edit.canonical.sections[0].blocks[1].text = 'Latest intro';
  const latest = timeline.record([edit, tasteEdit('tui', { cells: 96 }), tasteEdit('web', { spacing: 2 })],
    fence('second', 'latest'));
  const rolled = timeline.rollbackTaste('email', first.rev, fence('latest', 'rolled'));
  assert.deepEqual(rolled.invalidated, { surfaces: ['email'], bindings: [] });
  assert.deepEqual(rolled.taste, { web: { spacing: 2 }, email: { spacing: 1 }, tui: { cells: 96 } });
  assert.deepEqual(rolled.canonical, edit.canonical);
  assert.deepEqual(verifyTasteRollback(latest, rolled, 'email'), { ok: true, findings: [] });
  const safe = timeline.rollbackTaste('email', 'start', fence('rolled', 'safe'));
  assert.deepEqual(safe.taste, { ...rolled.taste, email: null });
  assert.deepEqual(timeline.undo(fence('safe', 'undo')).taste, rolled.taste);
});

test('the verifier detects damage to protected state', () => {
  const timeline = start();
  const before = timeline.replay();
  const after = timeline.replay();
  after.canonical.sections[0].blocks[0].heading = 'Changed local prose';
  after.canonical.doc.byline = 'Changed field value';
  after.canonical.schema.fields.pop();
  after.taste.email = { spacing: 2 };
  after.taste.tui = { cells: 96 };
  const verdict = verifyTasteRollback(before, after, 'email');
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.findings.map(({ path }) => path),
    ['canonical.sections', 'canonical.doc', 'canonical.schema', 'taste.tui']);
});

test('a mixed transaction publishes once and undoes and redoes as a unit', () => {
  const timeline = start();
  const edit = change();
  edit.canonical.doc.byline = 'Contributors';
  const edits = [tasteEdit('tui', { cells: 80 }), edit, tasteEdit('email', { spacing: 3 })];
  const committed = timeline.record(edits, fence('start', 'batch'));
  assert.deepEqual(committed.entry, { kind: 'edit', label: 'Edit', actor: 'person', edits });
  assert.deepEqual(committed.invalidated, shared('doc.byline'));
  const undone = timeline.undo(fence('batch', 'undone'));
  assert.deepEqual(undone.entry, { kind: 'undo', editRev: 'batch' });
  assert.deepEqual(undone.canonical, source());
  assert.deepEqual(undone.taste, { web: null, email: null, tui: null });
  assert.equal(timeline.undo(fence('undone', 'unused')), null);
  const redone = timeline.redo(fence('undone', 'redone'));
  assert.deepEqual(redone.entry, { kind: 'redo', editRev: 'batch' });
  assert.deepEqual(redone.taste, committed.taste);
});

test('transactions invalidate net changes in tier order', () => {
  const timeline = start();
  const edit = change();
  edit.canonical.doc.byline = 'Temporary';
  const point = timeline.record([tasteEdit('tui', { cells: 80 }), edit, tasteEdit('email', { spacing: 3 }),
    change(), tasteEdit('web', { spacing: 1 }), tasteEdit('web', null)], fence('start', 'batch'));
  assert.deepEqual(point.invalidated, { surfaces: ['email', 'tui'], bindings: [] });
  const same = timeline.record([tasteEdit('email', null), tasteEdit('email', { spacing: 3 })], fence('batch', 'same'));
  assert.deepEqual(same.invalidated, none);
});

test('redo follows undo order and old branches remain replayable', () => {
  const timeline = start();
  const first = timeline.record(tasteEdit('web', { spacing: 1 }), fence('start', 'first'));
  const second = timeline.record(tasteEdit('web', { spacing: 2 }), fence('first', 'second'));
  timeline.undo(fence('second', 'undo-two'));
  timeline.undo(fence('undo-two', 'undo-one'));
  assert.deepEqual(timeline.redo(fence('undo-one', 'redo-one')).taste, first.taste);
  assert.deepEqual(timeline.redo(fence('redo-one', 'redo-two')).taste, second.taste);
  const undone = timeline.undo(fence('redo-two', 'back'));
  const branch = timeline.record(tasteEdit('tui', { cells: 80 }), fence('back', 'branch'));
  assert.equal(timeline.redo(fence('branch', 'unused')), null);
  assert.deepEqual(timeline.replay('second'), second);
  assert.deepEqual(timeline.replay('back'), undone);
  assert.equal(branch.prevRev, 'back');
  assert.throws(() => timeline.undo(fence('branch', 'second')), /revision already in use/);
});

test('refusals keep the cursor and redo step intact', () => {
  const timeline = start();
  const first = timeline.record(tasteEdit('web', { spacing: 1 }), fence('start', 'first'));
  const stable = timeline.undo(fence('first', 'back'));
  assert.throws(() => timeline.record([], fence('back', 'next')), /transaction needs an edit/);
  assert.throws(() => timeline.redo(fence('first', 'next')), /stale revision/);
  assert.throws(() => timeline.rollbackTaste('email', 'missing', fence('back', 'next')), /unknown checkpoint/);
  const bad = { ...tasteEdit('web', null), canonical: source() };
  assert.throws(() => timeline.record([change(), bad], fence('back', 'next')), /tier-1 taste overlay/i);
  assert.deepEqual(timeline.replay(), stable);
  assert.deepEqual(timeline.redo(fence('back', 'next')).taste, first.taste);
});

test('inputs and returned points are detached from history', () => {
  const initial = source();
  const timeline = createSurfaceReplay('start', initial);
  const edit = change();
  edit.canonical.doc.byline = 'Later';
  const overlay = { spacing: { inset: 2 } };
  const result = timeline.record([edit, tasteEdit('email', overlay)], fence('start', 'batch'));
  const expected = timeline.replay();
  initial.doc.byline = edit.canonical.doc.byline = 'Outside edit';
  overlay.spacing.inset = 9;
  result.canonical.doc.byline = 'Return edit';
  result.invalidated.surfaces.length = 0;
  result.entry = null;
  assert.deepEqual(timeline.replay(), expected);
  assert.deepEqual(timeline.replay('start').canonical, source());
});

test('replay normalizes key order and rejects accessors without reading them', () => {
  const a = start(), b = start();
  const editA = tasteEdit('tui', { spacing: { top: 1, inset: 2 } });
  const editB = tasteEdit('tui', { spacing: { inset: 2, top: 1 } });
  assert.equal(JSON.stringify(a.record(editA, fence('start', 'taste'))),
    JSON.stringify(b.record(editB, fence('start', 'taste'))));
  let reads = 0;
  const accessor = { get spacing() { reads++; return 1; } };
  assert.throws(() => b.record(tasteEdit('tui', accessor), fence('taste', 'bad')), /enumerable data properties/);
  assert.equal(reads, 0);
  assert.equal(b.replay().rev, 'taste');
});
