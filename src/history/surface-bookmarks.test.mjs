import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addBookmark, compareBookmarks, createBookmarkRegistry, listBookmarks, protectedCheckpointIds,
  removeBookmark, renameBookmark,
} from './surface-bookmarks.js';
import { createTasteJournal, recordTasteIteration, rollbackTaste } from './taste-journal.js';

const revision = (id, sequence) => ({ id, sequence });
const first = revision('rev-a', 4);
const next = revision('rev-b', 9);
/** @param {'web' | 'email' | 'mail' | 'tui'} surface */
const pin = (surface, checkpointId, extras = {}) => ({ surface, checkpointId, ...extras });
const journal = (sourceRev, surface) => createTasteJournal({ sourceRev, surface, checkpoint: { blocks: [] } });

function reviewed(checkpoint, id, decision = 'use-stage-2') {
  return recordTasteIteration(checkpoint, {
    basedOn: checkpoint.head, id, candidate: { blocks: [], layout: id },
    translation: { ok: true, violations: [] }, comparison: { decision },
  });
}

function catalog() {
  return new Map([
    ['a-web', journal(first.id, 'web')],
    ['a-mail', reviewed(journal(first.id, 'mail'), 'a-mail-iteration')],
    ['b-mail', reviewed(journal(next.id, 'email'), 'b-mail-iteration')],
    ['b-tui', journal(next.id, 'tui')],
  ]);
}

function add(registry, checkpoints, slug = 'release-one', at = first, pins = [pin('web', 'a-web')]) {
  return addBookmark(registry, { slug, revision: at, pins }, checkpoints);
}

test('adds, renames and removes trimmed slugs in stable order', () => {
  const checkpoints = catalog();
  const empty = createBookmarkRegistry();
  const one = add(empty, checkpoints, '  release-one\t');
  const two = add(one, checkpoints, 'initial');
  const renamed = renameBookmark(two, ' initial ', ' trial ');
  const removed = removeBookmark(renamed, ' release-one ');

  assert.deepEqual(listBookmarks(empty), []);
  assert.deepEqual(listBookmarks(one).map(({ slug }) => slug), ['release-one']);
  assert.deepEqual(listBookmarks(two).map(({ slug }) => slug), ['initial', 'release-one']);
  assert.deepEqual(listBookmarks(renamed).map(({ slug }) => slug), ['release-one', 'trial']);
  assert.deepEqual(listBookmarks(removed), [{ ...listBookmarks(two)[0], slug: 'trial' }]);
  assert.equal(renameBookmark(removed, 'trial', ' trial '), removed);
});

test('refuses invalid, duplicate and missing slugs without changing the registry', () => {
  const checkpoints = catalog();
  const one = add(createBookmarkRegistry(), checkpoints);
  const two = add(one, checkpoints, 'trial');
  const stored = listBookmarks(two);
  for (const slug of ['', '  ', 'Upper', 'two words', '-trial', 'trial--one']) {
    assert.throws(() => add(two, checkpoints, slug), /lowercase slug/);
  }
  assert.throws(() => add(two, checkpoints, ' trial '), /duplicate bookmark slug trial/);
  assert.throws(() => renameBookmark(two, 'release-one', ' trial '), /duplicate bookmark slug trial/);
  assert.throws(() => renameBookmark(two, 'missing', 'new'), /unknown bookmark slug missing/);
  assert.throws(() => renameBookmark(two, 'trial', ' '), /lowercase slug/);
  assert.throws(() => removeBookmark(two, 'missing'), /unknown bookmark slug missing/);
  assert.throws(() => compareBookmarks(two, 'release-one', 'missing'), /unknown bookmark slug missing/);
  assert.throws(() => compareBookmarks(two, 'missing', 'trial'), /unknown bookmark slug missing/);
  assert.equal(listBookmarks(two), stored);
});

test('validates Stage 1 checkpoint IDs against both the source revision and the surface', () => {
  const checkpoints = catalog();
  const empty = createBookmarkRegistry();
  for (const invalid of [pin('web', ''), pin('web', ' a-web '), pin('web', 'missing'), pin('web', 'a-mail')]) {
    assert.throws(() => add(empty, checkpoints, 'trial', first, [invalid]), /missing Stage 1 checkpoint for web/);
  }
  assert.throws(() => add(empty, checkpoints, 'trial', next), /missing Stage 1 checkpoint for web at revision rev-b/);
  assert.throws(() => add(empty, new Map()), /missing Stage 1 checkpoint/);
  assert.throws(() => add(empty, checkpoints, 'trial', first, []), /needs at least one surface pin/);
  assert.throws(() => add(empty, checkpoints, 'trial', first, [
    // @ts-expect-error A non Tier-1 surface must be refused at runtime.
    pin('print', 'a-web'),
  ]), /unknown Tier-1 surface/);
  for (const sequence of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => add(empty, checkpoints, 'trial', revision(first.id, sequence)), /nonnegative sequence/);
  }
  assert.throws(() => add(empty, checkpoints, 'trial', revision('', 4)), /needs a revision ID/);
  const one = add(empty, checkpoints);
  assert.throws(() => add(one, checkpoints, 'trial', revision(first.id, 5)), /conflicting sequence/);
  assert.deepEqual(listBookmarks(empty), []);
});

test('normalizes either email alias and refuses two pins for the same surface', () => {
  const checkpoints = catalog();
  const empty = createBookmarkRegistry();
  const store = add(empty, checkpoints, 'trial', next, [pin('tui', 'b-tui'), pin('mail', 'b-mail')]);
  assert.deepEqual(listBookmarks(store)[0].pins.map(({ surface }) => surface), ['email', 'tui']);
  const other = add(empty, checkpoints, 'trial', first, [pin('email', 'a-mail')]);
  assert.equal(listBookmarks(other)[0].pins[0].surface, 'email');
  assert.throws(() => add(empty, checkpoints, 'trial', first, [pin('email', 'a-mail'), pin('mail', 'a-mail')]),
    /duplicate pin for email/);
});

test('compares Stage 1, the active Stage 2 candidate and a recorded iteration on one checkpoint', () => {
  const checkpoints = catalog();
  const checkpoint = reviewed(checkpoints.get('a-mail'), 'a-mail-review', 'refine-stage-2');
  checkpoints.set('a-mail', checkpoint);
  const empty = createBookmarkRegistry();
  const safe = add(empty, checkpoints, 'safe', first, [pin('email', 'a-mail', { stage2Id: null })]);
  const active = add(safe, checkpoints, 'active', first, [pin('mail', 'a-mail')]);
  const store = add(active, checkpoints, 'trial', first, [pin('email', 'a-mail', { stage2Id: 'a-mail-review' })]);
  const changes = compareBookmarks(store, ' safe ', 'active');
  assert.deepEqual(changes.revision, { from: first, to: first, delta: 0 });
  assert.deepEqual(changes.surfaces, [{
    surface: 'email', from: { stage1Id: 'a-mail', stage2Id: null },
    to: { stage1Id: 'a-mail', stage2Id: 'a-mail-iteration' }, bindings: { added: [], removed: [], changed: [] },
  }]);
  assert.equal(compareBookmarks(store, 'trial', 'safe').surfaces[0].from.stage2Id, 'a-mail-review');
  checkpoints.set('a-mail', rollbackTaste(checkpoint));
  assert.deepEqual(compareBookmarks(store, 'safe', 'active'), changes);
  const updated = add(store, checkpoints, 'rolled-back', first, [pin('email', 'a-mail')]);
  assert.equal(compareBookmarks(updated, 'safe', 'rolled-back').surfaces[0].to.stage2Id, null);
  assert.throws(() => add(store, checkpoints, 'foreign', first, [
    pin('email', 'a-mail', { stage2Id: 'b-mail-iteration' }),
  ]), /unknown Stage 2 candidate/);
});

test('compares coverage, candidate IDs and binding changes for both directions', () => {
  const checkpoints = catalog();
  const before = add(createBookmarkRegistry(), checkpoints, 'release-one', first, [
    pin('email', 'a-mail', { bindings: { 'story.same': { z: [1], a: 'x' }, 'story.title': 1, 'story.link': null } }),
    pin('web', 'a-web', { bindings: { 'story.summary': { blockId: 'summary' } } }),
  ]);
  const store = add(before, checkpoints, 'release-two', next, [
    pin('tui', 'b-tui', { bindings: { 'story.summary': { blockId: 'intro' } } }),
    pin('mail', 'b-mail', { bindings: { 'story.title': 2, 'story.details': null, 'story.same': { a: 'x', z: [1] } } }),
  ]);
  const comparison = compareBookmarks(store, 'release-one', 'release-two');
  assert.deepEqual(comparison, {
    from: 'release-one', to: 'release-two', revision: { from: first, to: next, delta: 5 },
    coverage: { added: ['tui'], removed: ['web'], retained: ['email'] },
    surfaces: [
      { surface: 'web', from: { stage1Id: 'a-web', stage2Id: null }, to: null,
        bindings: { added: [], removed: ['story.summary'], changed: [] } },
      { surface: 'email', from: { stage1Id: 'a-mail', stage2Id: 'a-mail-iteration' },
        to: { stage1Id: 'b-mail', stage2Id: 'b-mail-iteration' },
        bindings: { added: ['story.details'], removed: ['story.link'], changed: ['story.title'] } },
      { surface: 'tui', from: null, to: { stage1Id: 'b-tui', stage2Id: null },
        bindings: { added: ['story.summary'], removed: [], changed: [] } },
    ],
  });
  const reverse = compareBookmarks(store, 'release-two', 'release-one');
  assert.equal(reverse.revision.delta, -5);
  assert.deepEqual(reverse.coverage, { added: ['web'], removed: ['tui'], retained: ['email'] });
  assert.deepEqual(reverse.surfaces, comparison.surfaces.map(({ surface, from, to, bindings }) => ({
    surface, from: to, to: from,
    bindings: { added: bindings.removed, removed: bindings.added, changed: bindings.changed },
  })));
});

test('refuses unsafe binding paths and non-data input without invoking accessors', () => {
  const empty = createBookmarkRegistry();
  const checkpoints = catalog();
  assert.throws(() => add(empty, checkpoints, 'trial', first, [
    pin('web', 'a-web', { bindings: { 'story.constructor': 'value' } }),
  ]), /safe field paths/);
  assert.throws(() => add(empty, checkpoints, 'trial', first, [
    pin('web', 'a-web', { bindings: { get title() { return assert.fail('binding getter ran'); } } }),
  ]), /enumerable data properties/);
  const cycle = [];
  cycle.push(cycle);
  assert.throws(() => add(empty, checkpoints, 'trial', first, [
    pin('web', 'a-web', { bindings: { title: cycle } }),
  ]), /acyclic JSON data/);
  assert.deepEqual(listBookmarks(empty), []);
});

test('detaches caller data and freezes the registry and comparison descriptors', () => {
  const checkpoints = catalog();
  const bindings = { title: { locations: ['headline'] } };
  const at = revision(first.id, first.sequence);
  const selection = pin('web', 'a-web', { bindings });
  const input = { slug: 'trial', revision: at, pins: [selection] };
  const store = addBookmark(createBookmarkRegistry(), input, checkpoints);
  bindings.title.locations.push('summary');
  at.sequence = 10;
  selection.checkpointId = 'other';
  input.pins.length = 0;
  assert.deepEqual(listBookmarks(store), [{ slug: 'trial', revision: first, pins: [{
    surface: 'web', candidates: { stage1Id: 'a-web', stage2Id: null }, bindings: { title: { locations: ['headline'] } },
  }] }]);
  const comparison = compareBookmarks(store, 'trial', 'trial');
  function assertFrozen(value) {
    if (value === null || typeof value !== 'object') return;
    assert.ok(Object.isFrozen(value));
    Object.values(value).forEach(assertFrozen);
  }
  assertFrozen(store);
  assertFrozen(comparison);
  assertFrozen(protectedCheckpointIds(store));
});

test('protects deduplicated Stage 1 IDs until the last referencing bookmark is removed', () => {
  const checkpoints = catalog();
  const empty = createBookmarkRegistry();
  const one = add(empty, checkpoints, 'release-one', first, [pin('web', 'a-web'), pin('email', 'a-mail')]);
  const two = add(one, checkpoints, 'mail-release', first, [pin('mail', 'a-mail')]);
  const three = add(two, checkpoints, 'release-two', next, [pin('tui', 'b-tui')]);
  const renamed = renameBookmark(three, 'release-one', 'archived');
  const prune = (store) => {
    const keep = new Set(protectedCheckpointIds(store));
    return [...checkpoints.keys()].filter((id) => keep.has(id));
  };
  assert.deepEqual(protectedCheckpointIds(empty), []);
  assert.deepEqual(protectedCheckpointIds(renamed), ['a-mail', 'a-web', 'b-tui']);
  assert.deepEqual(prune(renamed), ['a-web', 'a-mail', 'b-tui']);
  const removed = removeBookmark(renamed, 'archived');
  assert.deepEqual(prune(removed), ['a-mail', 'b-tui']);
  assert.deepEqual(prune(removeBookmark(removed, 'mail-release')), ['b-tui']);
  assert.deepEqual(prune(three), ['a-web', 'a-mail', 'b-tui']);
  assert.equal(checkpoints.size, 4);
});
