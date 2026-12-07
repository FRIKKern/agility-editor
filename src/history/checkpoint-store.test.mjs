import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  createCheckpointStore, listCheckpoints, loadCheckpoint, pinCheckpoint, pruneCheckpoints, saveCheckpoint,
} from './checkpoint-store.js';
import { createTasteJournal, recordTasteIteration } from './taste-journal.js';

function stageOne(docId = 'story', title = 'First edition') {
  return {
    stage: 1,
    docId,
    doc: { type: 'page', sections: [{ id: 'intro', blocks: [
      { id: 'title', type: 'heading', binding: { field: 'story.title', mode: 'text', fallback: 'Welcome' } },
      { id: 'body', type: 'paragraph', text: 'Read on' },
    ] }] },
    schema: { type: 'page', fields: [{ name: 'story.title', title: 'Title', type: 'string', required: true }] },
    values: { story: { title } },
  };
}

const fresh = (/** @type {unknown} */ input = stageOne()) => saveCheckpoint(createCheckpointStore(), input);
const listedIds = (store) => listCheckpoints(store).map(({ id }) => id);
const jsonCopy = (value) => JSON.parse(JSON.stringify(value));

function reverseMembers(value) {
  if (Array.isArray(value)) return value.map(reverseMembers);
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseMembers(item)]));
  return value;
}

function approved(sourceRev, surface) {
  const journal = createTasteJournal({ sourceRev, surface, checkpoint: { nodes: [] } });
  return recordTasteIteration(journal, {
    basedOn: journal.head,
    id: 'edition',
    candidate: { nodes: [{ id: 'title', style: { inset: 2 } }] },
    translation: { ok: true, violations: [] },
    comparison: { decision: 'use-stage-2' },
  }).entries[0];
}

function stageTwo(base, surface = 'email') {
  return { stage: 2, base, overlays: { [surface]: approved(base, surface) } };
}

test('saves detached, deeply frozen documents, schemas and values', () => {
  const input = stageOne();
  const expected = jsonCopy(input);
  const initial = createCheckpointStore();
  const { store, id } = saveCheckpoint(initial, input);
  assert.deepEqual(listCheckpoints(initial), []);
  assert.deepEqual(listedIds(store), [id]);

  input.doc.sections[0].blocks[0].binding.field = 'story.other';
  input.schema.fields[0].title = 'Other';
  input.values.story.title = 'Later';
  const snapshot = loadCheckpoint(store, id);
  assert.deepEqual(snapshot, expected);
  assert.ok(snapshot.stage === 1);
  assert.ok(Object.isFrozen(snapshot.doc.sections[0].blocks[0].binding));
  assert.ok(Object.isFrozen(snapshot.schema.fields[0]));
  assert.ok(Object.isFrozen(snapshot.values.story));
  assert.ok(Object.isFrozen(listCheckpoints(store)));
});

test('fingerprints match SHA-256, including Unicode and JSON escapes', () => {
  for (const length of [0, 1, 55, 56, 63, 64, 127]) {
    const input = stageOne('story', '界🎬%\n"\ud800'.repeat(length));
    const { store, id } = fresh(input);
    const canonical = JSON.stringify(loadCheckpoint(store, id));
    assert.equal(id, `checkpoint-v1-${createHash('sha256').update(canonical).digest('hex')}`);
    assert.equal(fresh(reverseMembers(input)).id, id);
  }
});

test('reading order, document id, schema and values affect the content id', () => {
  const input = stageOne();
  const { id, store } = fresh(input);
  assert.deepEqual(saveCheckpoint(store, reverseMembers(input)), { id, store });
  const revised = stageOne();
  revised.doc.sections[0].blocks.reverse();
  assert.notEqual(fresh(revised).id, id);
  revised.schema.fields[0].title = 'Headline';
  assert.notEqual(fresh({ ...input, schema: revised.schema }).id, id);
  assert.notEqual(fresh(stageOne('other')).id, id);
  assert.notEqual(fresh(stageOne('story', 'New')).id, id);
});

test('preserves fallbacks and JSON metadata', () => {
  const input = stageOne();
  const metadata = JSON.parse('{"__proto__":{"marker":true}}');
  const shared = { note: 'Shared' };
  const { store, id } = fresh({ ...input, values: {}, doc: { ...input.doc, metadata, items: [shared, shared, -0] } });
  const snapshot = loadCheckpoint(store, id);
  assert.ok(snapshot.stage === 1);
  assert.equal(snapshot.doc.sections[0].blocks[0].binding.fallback, 'Welcome');
  assert.ok(Object.hasOwn(Object(snapshot.doc.metadata), '__proto__'));
  assert.equal(Object.getPrototypeOf(snapshot.doc.metadata), Object.prototype);
  assert.deepEqual(snapshot.doc.items, [{ note: 'Shared' }, { note: 'Shared' }, 0]);
});

test('saves approved Web, Email and TUI iterations', () => {
  const base = fresh();
  const overlays = Object.fromEntries(['web', 'email', 'tui'].map((surface) => [surface, approved(base.id, surface)]));
  const input = jsonCopy({ stage: 2, base: base.id, overlays });
  const { store, id } = saveCheckpoint(base.store, input);
  const snapshot = loadCheckpoint(store, id);
  assert.deepEqual(snapshot, { stage: 2, base: base.id, overlays });
  assert.deepEqual(loadCheckpoint(store, base.id), stageOne());
  input.overlays.email.candidate.nodes[0].style.inset = 8;
  assert.ok(snapshot.stage === 2);
  const nodes = snapshot.overlays.email.candidate.nodes;
  assert.equal(nodes[0].style.inset, 2);
  assert.ok(Object.isFrozen(nodes[0].style));
  assert.equal(saveCheckpoint(store, reverseMembers({ ...input, overlays })).id, id);
  assert.notEqual(saveCheckpoint(store, input).id, id);
});

test('requires a stored Stage 1 base and fingerprints its exact revision', () => {
  const base = fresh();
  const edition = saveCheckpoint(base.store, stageTwo(base.id));
  const updated = saveCheckpoint(edition.store, stageOne('story', 'Updated'));
  const sameOverlay = { ...stageTwo(base.id), base: updated.id };
  assert.notEqual(saveCheckpoint(updated.store, sameOverlay).id, edition.id);
  for (const id of ['absent', edition.id]) {
    assert.throws(() => saveCheckpoint(edition.store, stageTwo(id)), /expected a stored Stage 1 checkpoint/);
  }
});

test('refuses unsupported surfaces, empty overlays and unapproved iterations', () => {
  const base = fresh();
  const valid = approved(base.id, 'email');
  for (const surface of ['mail', 'pdf', 'Web', '__proto__']) {
    assert.throws(() => saveCheckpoint(base.store, stageTwo(base.id, surface)), /Tier-1 surface/);
  }
  assert.throws(() => saveCheckpoint(base.store, { ...stageTwo(base.id), overlays: {} }), /Stage 2 requires/);
  for (const invalid of [
    { ...valid, decision: 'refine-stage-2' },
    { ...valid, comparison: { decision: 'rollback-to-stage-1' } },
    { ...valid, translation: { ok: false, violations: [] } },
    { ...valid, translation: { ok: true, violations: [{ code: 'field-missing' }] } },
    { ...valid, candidate: {} },
  ]) {
    const input = { ...stageTwo(base.id), overlays: { email: invalid } };
    assert.throws(() => saveCheckpoint(base.store, input), /approved Taste iteration/);
  }
});

test('rejects malformed Stage 1 data', () => {
  const input = stageOne();
  assert.throws(() => fresh({ ...input, stage: 3 }), /Stage 1 or Stage 2/);
  assert.throws(() => fresh({ ...input, docId: ' ' }), /Stage 1 requires/);
  assert.throws(() => fresh({ ...input, doc: { blocks: [{ id: 'x' }] } }), /block type/);
  assert.throws(() => fresh({ ...input, schema: { type: 'page', fields: [] } }), /absent from the schema/);
  const unbound = { ...input, doc: { blocks: [] }, values: { story: { title: false } } };
  assert.throws(() => fresh(unbound), /wrong type/);
});

test('rejects non-JSON data without invoking accessors', () => {
  let called = 0;
  const getter = { get value() { called++; return 1; } };
  const top = { ...stageOne(), get stage() { called++; return 1; } };
  const cycle = { items: [] };
  cycle.items.push(cycle);
  for (const invalid of [getter, cycle, undefined, NaN, Infinity, 1n, new Date(), Array(1),
    Object.assign([], { extra: 1 }), Object.create({ value: 1 }), { [Symbol()]: 1 },
    Object.defineProperty({}, 'hidden', { value: 1 }), { toJSON() { called++; return {}; } }]) {
    const input = stageOne();
    assert.throws(() => fresh({ ...input, doc: { ...input.doc, invalid } }), TypeError);
  }
  assert.throws(() => fresh(top), /enumerable data properties/);
  assert.throws(() => createCheckpointStore({ version: 1, get entries() { called++; return []; } }), TypeError);
  assert.equal(called, 0);
});

test('restores a pinned base saved more recently than its overlay', () => {
  const base = fresh();
  const edition = saveCheckpoint(base.store, stageTwo(base.id));
  const pinned = pinCheckpoint(edition.store, base.id);
  const raw = jsonCopy(saveCheckpoint(pinned, stageOne()).store);
  const reopened = createCheckpointStore(raw);
  assert.deepEqual(listedIds(reopened), [base.id, edition.id]);
  assert.equal(listCheckpoints(reopened)[0].pinned, true);
  assert.deepEqual(loadCheckpoint(reopened, edition.id), stageTwo(base.id));
  raw.entries[1].snapshot.values.story.title = 'Edited';
  assert.deepEqual(loadCheckpoint(reopened, base.id), stageOne());
});

test('refuses corrupt restored stores', () => {
  const base = fresh();
  const { store } = saveCheckpoint(base.store, stageTwo(base.id));
  const check = (edit, expected) => {
    const raw = jsonCopy(store);
    edit(raw);
    assert.throws(() => createCheckpointStore(raw), expected);
  };
  check((raw) => { raw.version = 2; }, /version 1 checkpoint store/);
  check((raw) => { raw.entries[0].id = 'tampered'; }, /fingerprint mismatch/);
  check((raw) => { raw.entries[0].snapshot.values.story.title = 'Tampered'; }, /fingerprint mismatch/);
  check((raw) => { raw.entries[1].snapshot.overlays.email.candidate.nodes = []; }, /fingerprint mismatch/);
  check((raw) => { raw.entries[0].pinned = 1; }, /invalid checkpoint entry/);
  check((raw) => raw.entries.push(raw.entries[0]), /duplicate checkpoint id/);
  check((raw) => raw.entries.shift(), /expected a stored Stage 1 checkpoint/);
});

test('prune keeps each document latest, pins and retained overlay bases', () => {
  const a = fresh();
  const aOverlay = saveCheckpoint(a.store, stageTwo(a.id));
  const aLatest = saveCheckpoint(aOverlay.store, stageOne('story', 'New publication'));
  const b = saveCheckpoint(aLatest.store, stageOne('notice', 'First notice'));
  const bLatest = saveCheckpoint(b.store, stageOne('notice', 'Second notice'));
  const bOverlay = saveCheckpoint(bLatest.store, stageTwo(bLatest.id, 'tui'));
  const pinned = pinCheckpoint(pinCheckpoint(bOverlay.store, b.id), aOverlay.id);
  const pruned = pruneCheckpoints(pinned);
  assert.deepEqual(listedIds(pruned), [bLatest.id, b.id, aLatest.id, aOverlay.id, a.id]);
  assert.equal(loadCheckpoint(pruned, bOverlay.id), null);
  assert.equal(pruneCheckpoints(pruned), pruned);

  const unpinned = pinCheckpoint(pinCheckpoint(pruned, aOverlay.id, false), b.id, false);
  assert.deepEqual(listedIds(pruneCheckpoints(unpinned)), [bLatest.id, aLatest.id]);
});

test('prune honors the recent count and re-saves update recency', () => {
  const first = fresh();
  const second = saveCheckpoint(first.store, stageOne('story', 'Revised'));
  const overlay = saveCheckpoint(second.store, stageTwo(first.id));
  assert.equal(pruneCheckpoints(overlay.store, 1), overlay.store);
  const restored = saveCheckpoint(overlay.store, stageOne());
  assert.equal(restored.id, first.id);
  assert.deepEqual(listedIds(pruneCheckpoints(restored.store)), [first.id]);
  assert.deepEqual(listedIds(pruneCheckpoints(restored.store, 2)), [first.id, overlay.id]);
});

test('unknown ids and invalid pruning and pin inputs preserve the store', () => {
  const { store, id } = fresh();
  assert.equal(loadCheckpoint(store, 'unknown'), null);
  assert.throws(() => pinCheckpoint(store, 'unknown'), /unknown checkpoint/);
  assert.throws(() => pinCheckpoint(store, id, /** @type {any} */ ('yes')), /boolean/);
  const pinned = pinCheckpoint(store, id);
  assert.equal(pinCheckpoint(pinned, id), pinned);
  assert.equal(listCheckpoints(store)[0].pinned, false);
  for (const keep of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => pruneCheckpoints(store, keep), /expected a nonnegative safe integer/);
  }
});
