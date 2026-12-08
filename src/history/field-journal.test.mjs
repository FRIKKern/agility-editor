import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLegacySurfaceId } from '../model/surface-id.js';
import { mapBlockSlots } from '../ops/slot-map.js';
import { createCheckpointStore, loadCheckpoint, saveCheckpoint } from './checkpoint-store.js';
import { createFieldJournal } from './field-journal.js';

const section = () => ({ id: 'intro', blocks: [{ id: 'lead', type: 'heading', slots: { title: 'Local title' } }] });
const source = () => ({
  doc: { story: { title: 'First edition', summary: 'Opening' } },
  schema: { type: 'page', fields: [
    { name: 'story.title', type: 'string', title: 'Title' },
    { name: 'story.photo', type: 'image', title: 'Photo' },
    { name: 'stats.count', type: 'number', title: 'Count' },
  ] },
  surfaces: { web: section(), mail: section(), tui: section() },
});

const fence = (ifRev, rev) => ({ ifRev, rev });
const title = (value, surface = 'web') => ({ kind: 'field-set', surface, field: 'story.title', value });
const bind = (surface, binding = { field: 'story.title' }) => ({
  kind: 'slot-bind', surface, elementId: 'lead', slot: 'title', binding,
});
const unbind = (surface) => ({ kind: 'slot-unbind', surface, elementId: 'lead', slot: 'title' });
const sync = (surface, projection) => ({ kind: 'surface-sync', surface, projection });
const start = () => createFieldJournal('start', source());
const element = (point, surface) => point.snapshot.surfaces[surface].blocks[0];

function assertFrozen(value) {
  if (value !== null && typeof value === 'object') {
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) assertFrozen(child);
  }
}

test('binds one shared field across Tier-1 surfaces from a saved checkpoint', () => {
  const input = source();
  const { store, id } = saveCheckpoint(createCheckpointStore(), {
    stage: 1, docId: 'story', doc: { type: 'page', sections: [input.surfaces.web] },
    schema: input.schema, values: input.doc,
  });
  const checkpoint = loadCheckpoint(store, id);
  assert.equal(checkpoint.stage, 1);
  const journal = createFieldJournal(id, { ...input, doc: checkpoint.values });
  journal.record(bind('web'), fence(id, 'web-bind'));
  journal.record(bind('mail'), fence('web-bind', 'email-bind'));
  journal.record(bind('tui'), fence('email-bind', 'tui-bind'));
  const changed = journal.record(title('Next edition', 'tui'), fence('tui-bind', 'changed'));
  assert.equal(journal.entry('web-bind').baseRev, id);
  assert.equal(journal.entry('email-bind').change.surface, 'email');

  let rev = changed.rev;
  for (const surface of ['web', 'email', 'tui']) {
    const projection = mapBlockSlots(element(changed, surface), toLegacySurfaceId(surface), {
      doc: changed.snapshot.doc,
    });
    assert.equal(projection.slots.title.text, 'Next edition');
    const point = journal.record(sync(surface, projection), fence(rev, `sync-${surface}`));
    assert.deepEqual(point.snapshot.projections[surface], projection);
    rev = point.rev;
  }
  const detached = journal.record(unbind('mail'), fence(rev, 'detach'));
  assert.equal(element(detached, 'email').slots.title, 'Local title');
  assert.equal(detached.snapshot.projections.email, null);
  assert.ok(detached.snapshot.projections.web && detached.snapshot.projections.tui);
  assert.deepEqual(journal.replay(id).snapshot.doc, input.doc);
  const write = journal.record(title('Latest edition'), fence('detach', 'latest'));
  assert.deepEqual(write.snapshot.projections, { web: null, email: null, tui: null });
});

test('undo, redo and checkpoint rollback publish new entries and preserve abandoned revisions', () => {
  const journal = start();
  const first = journal.record(title('Second'), fence('start', 'first'));
  const second = journal.record(bind('email'), fence('first', 'second'));
  const third = journal.record(sync('tui', { cells: 96 }), fence('second', 'third'));
  const ledger = journal.entries();
  const undone = journal.undo(fence('third', 'undone'), 2);
  assert.equal(undone.cursor, 1);
  assert.deepEqual(undone.snapshot, first.snapshot);
  assert.deepEqual(undone.entry, { id: 'undone', baseRev: 'third', change: { kind: 'undo', steps: 2,
    targetRev: 'first' } });
  const redone = journal.redo(fence('undone', 'redone'));
  assert.equal(redone.cursor, 2);
  assert.deepEqual(redone.snapshot, second.snapshot);
  assert.equal(redone.entry.change.targetRev, 'second');
  const branched = journal.record(title('A new branch'), fence('redone', 'branch'));
  assert.throws(() => journal.redo(fence('branch', 'unavailable')), /out of range/);
  const rolled = journal.rollback('third', fence('branch', 'rolled'));
  assert.equal(rolled.cursor, 4);
  assert.deepEqual(rolled.snapshot, third.snapshot);
  assert.deepEqual(rolled.entry.change, { kind: 'rollback', targetRev: 'third' });
  assert.deepEqual(journal.undo(fence('rolled', 'back')).snapshot, branched.snapshot);
  assert.deepEqual(journal.redo(fence('back', 'forward')).snapshot, third.snapshot);
  assert.deepEqual(journal.rollback('start', fence('forward', 'reset')).snapshot, journal.replay('start').snapshot);
  assert.equal(ledger.length, 3);
  assert.deepEqual(journal.entries().slice(3).map(({ id }) => id),
    ['undone', 'redone', 'branch', 'rolled', 'back', 'forward', 'reset']);
});

test('detaches and freezes checkpoints, writes and ledger reads', () => {
  const input = source();
  const original = structuredClone(input);
  const journal = createFieldJournal('start', input);
  assert.deepEqual(input, original);
  input.doc.story.title = 'Outside change';
  const binding = { field: 'story.title', fallback: 'Default title' };
  const attached = journal.record(bind('email', binding), fence('start', 'attach'));
  binding.fallback = 'Outside default';
  const photo = { src: '/trail.png', alt: 'Trail' };
  const updated = journal.record({ ...title(photo), field: 'story.photo' }, fence('attach', 'updated'));
  photo.alt = 'Outside alt';
  const projection = [{ visible: { reading: ['Trail'] } }];
  const point = journal.record(sync('mail', projection), fence('updated', 'projected'));
  projection[0].visible.reading.push('Outside projection');
  assert.deepEqual(journal.replay('start').snapshot.doc, original.doc);
  assert.deepEqual(updated.entry.change.value, { src: '/trail.png', alt: 'Trail' });
  assert.deepEqual(point.snapshot.projections.email, [{ visible: { reading: ['Trail'] } }]);
  assert.equal(element(attached, 'email').slots.title.binding.fallback, 'Default title');
  assertFrozen(journal);
  assertFrozen(journal.entries());
  for (const rev of ['start', 'attach', 'updated', 'projected']) assertFrozen(journal.replay(rev));
});

test('refuses stale writes, unknown ids and invalid steps without consuming a revision', () => {
  const journal = start();
  const first = journal.record(title('Second'), fence('start', 'first'));
  for (const run of [
    () => journal.record(title('New'), fence('start', 'next')),
    () => journal.undo(fence('start', 'next')),
    () => journal.redo(fence('start', 'next')),
    () => journal.rollback('start', fence('start', 'next')),
  ]) assert.throws(run, /stale base revision/);
  assert.throws(() => journal.record(title('Again'), fence('first', 'start')), /already in use/);
  for (const revision of ['missing', 'toString']) {
    assert.throws(() => journal.entry(revision), /unknown entry id/);
    assert.throws(() => journal.replay(revision), /unknown checkpoint revision/);
    assert.throws(() => journal.rollback(revision, fence('first', 'next')), /unknown checkpoint revision/);
  }
  assert.throws(() => journal.entry('start'), /unknown entry id/);
  for (const steps of [0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => journal.undo(fence('first', 'next'), steps), /positive safe integer/);
  }
  assert.throws(() => journal.undo(fence('first', 'next'), 2), /out of range/);
  assert.throws(() => journal.redo(fence('first', 'next')), /out of range/);
  assert.equal(journal.replay(), first);
  assert.deepEqual(journal.entries(), [first.entry]);
  assert.equal(journal.undo(fence('first', 'next')).rev, 'next');
});

test('refuses invalid mutations atomically', () => {
  const journal = start();
  for (const [mutation, error] of [
    [{ ...title('Next'), kind: 'mystery' }, /unknown field mutation/],
    [title('Next', 'pdf'), /Unsupported Tier-1 surface/],
    [{ ...title('Next'), field: '__proto__.title' }, /unknown document field/],
    [title(3), /wrong field type/],
    [bind('email', { field: 'story.photo' }), /incompatible/],
    [{ ...bind('web'), elementId: 'absent' }, /unknown element/],
    [unbind('web'), /has no binding/],
    [sync('tui', null), /needs a projection/],
  ]) assert.throws(() => journal.record(mutation, fence('start', 'next')), error);
  assert.deepEqual(journal.entries(), []);
  const next = journal.record({ ...title(3), field: 'stats.count' }, fence('start', 'next'));
  assert.deepEqual(next.snapshot.doc, { ...source().doc, stats: { count: 3 } });
});

test('rejects accessors without invoking getters', () => {
  const journal = start();
  let reads = 0;
  const accessor = (value, key) => Object.defineProperty(value, key, {
    enumerable: true, get() { reads++; throw new Error('getter ran'); },
  });
  const altered = source();
  accessor(altered.surfaces.web.blocks[0].slots, 'title');
  const write = fence('start', 'next');
  for (const run of [
    () => createFieldJournal('start', accessor(source(), 'doc')),
    () => createFieldJournal('start', altered),
    () => journal.record(accessor(title('Next'), 'kind'), write),
    () => journal.record(bind('email', accessor({ field: 'story.title' }, 'fallback')), write),
    () => journal.record(sync('tui', accessor(['hello'], '0')), write),
    () => journal.record(title('Next'), accessor(fence('start', 'next'), 'ifRev')),
    () => journal.undo(accessor(fence('start', 'next'), 'rev')),
  ]) assert.throws(run, /needs own data/);
  assert.equal(reads, 0);
  assert.deepEqual(journal.entries(), []);
});

test('accepts null prototypes and rejects inherited fields and alias collisions', () => {
  const input = Object.assign(Object.create(null), source());
  const journal = createFieldJournal('start', input);
  const valid = Object.assign(Object.create(null), title('Updated'));
  journal.record(valid, Object.assign(Object.create(null), fence('start', 'next')));
  assert.equal(journal.replay().rev, 'next');

  let reads = 0;
  const inherited = Object.create({ get field() { reads++; return 'story.title'; } });
  assert.throws(() => createFieldJournal('start', Object.create(source())), /acyclic plain data/);
  input.surfaces.email = section();
  assert.throws(() => createFieldJournal('start', input), /one section per Tier-1 surface/);
  assert.throws(() => journal.record(bind('web', inherited), fence('next', 'bad')), /acyclic plain data/);
  assert.throws(() => journal.record(title('Again'), Object.create(fence('next', 'bad'))), /acyclic plain data/);
  assert.equal(reads, 0);
});

test('requires dense, standard arrays', () => {
  const journal = start();
  const holes = new Array(2);
  const disguised = Object.assign(new Array(1), { extra: 'not an index' });
  const extra = Object.assign([1], { extra: 'not an index' });
  const exotic = Object.setPrototypeOf([1], Object.create(Array.prototype));
  for (const list of [holes, disguised, extra, exotic]) {
    const input = source();
    Reflect.set(input.surfaces.web, 'blocks', list);
    assert.throws(() => createFieldJournal('start', input), /dense array|own data|acyclic plain data/);
    assert.throws(() => journal.record(sync('tui', { rows: list }), fence('start', 'next')),
      /dense array|own data|acyclic plain data/);
  }
  const trapped = new Proxy([1], { get() { throw new Error('getter ran'); } });
  assert.deepEqual(journal.record(sync('tui', trapped), fence('start', 'next')).snapshot.projections.tui, [1]);
});
