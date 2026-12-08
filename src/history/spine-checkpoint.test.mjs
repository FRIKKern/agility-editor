import assert from 'node:assert/strict';
import test from 'node:test';
import { createSpineCheckpoint, pruneSpineCheckpoints, restoreSpineCheckpoint } from './spine-checkpoint.js';

function state(rev = 7) {
  return {
    doc: { id: 'article', rev, fields: [
      { name: 'story.title', title: 'Title', type: 'text', value: 'First edition' },
      { name: 'story.note', title: 'Note', type: 'portableDoc', value: { blocks: [{ text: 'Read on' }] } },
      { name: 'story.featured', title: 'Featured', type: 'boolean', value: false },
    ] },
    bindings: [
      { elementId: 'title', slot: 'title', field: 'story.title', mode: 'text', fallback: 'Untitled' },
      { elementId: 'intro', slot: 'body', field: 'story.note', mode: 'rich' },
      { elementId: 'lead', field: 'story.title' },
    ],
    surfaces: { tui: { rev }, web: { rev, proof: { runs: [1, 2] } }, email: { rev } },
  };
}

const storeOf = (...entries) => ({ version: 1, entries });
const saved = (rev = 7, createdAt = 40, pinned = false) =>
  createSpineCheckpoint(state(rev), `Edition ${rev}`, { createdAt, pinned });
const jsonCopy = (data) => JSON.parse(JSON.stringify(data));
const invalid = (/** @type {unknown} */ data) => /** @type {any} */ (data);

/** @param {unknown} value */
function assertFrozen(value) {
  if (!value || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('captures detached field values, attachments, and watermarks in canonical order', () => {
  const input = state();
  const checkpoint = createSpineCheckpoint(input, 'First checkpoint', { pinned: true, createdAt: 25 });
  assert.deepEqual([checkpoint.label, checkpoint.createdAt, checkpoint.pinned], ['First checkpoint', 25, true]);
  const { doc, bindings, surfaces } = checkpoint.snapshot;
  assert.deepEqual([doc.id, doc.rev], ['article', 7]);
  assert.deepEqual(doc.fields.map(({ name }) => name), ['story.featured', 'story.note', 'story.title']);
  assert.deepEqual(bindings.map(({ elementId }) => elementId), ['intro', 'lead', 'title']);
  assert.deepEqual(Object.keys(surfaces), ['web', 'email', 'tui']);

  invalid(input.doc.fields[1].value).blocks[0].text = 'Edited';
  input.bindings[0].field = 'story.note';
  input.surfaces.web.proof.runs.push(3);
  assert.deepEqual(doc.fields[1].value, { blocks: [{ text: 'Read on' }] });
  assert.equal(bindings.at(-1).field, 'story.title');
  assert.deepEqual(surfaces.web.proof, { runs: [1, 2] });
  assertFrozen(checkpoint);
  assert.throws(() => { invalid(checkpoint.snapshot.bindings).push({}); }, TypeError);
});

test('fingerprints canonical content and keeps pins outside the fingerprint', () => {
  const input = state();
  const first = createSpineCheckpoint(input, 'First');
  assert.deepEqual([first.createdAt, first.pinned], [0, false]);
  input.doc.fields.reverse();
  input.bindings.reverse();
  assert.deepEqual(createSpineCheckpoint(input, 'First'), first);
  assert.equal(createSpineCheckpoint(input, 'First', { pinned: true }).id, first.id);
  input.surfaces.web.proof.runs.reverse();
  assert.notEqual(createSpineCheckpoint(input, 'First').id, first.id);
});

test('canonicalizes the legacy mail key and rejects conflicting mappings even with identical values', () => {
  const input = state();
  const first = createSpineCheckpoint(input, 'First');
  const { email, ...other } = input.surfaces;
  const legacy = createSpineCheckpoint({ ...input, surfaces: { ...other, mail: email } }, 'First');
  assert.deepEqual(legacy, first);
  assert.throws(() => createSpineCheckpoint({ ...input, surfaces: { ...input.surfaces, mail: email } }, 'First'),
    /conflicting mail and email/);
});

test('restores the full canonical snapshot with requested watermarks after a serialized round trip', () => {
  const before = saved(6), after = saved(7);
  const store = jsonCopy(storeOf(before, after));
  assert.deepEqual(restoreSpineCheckpoint(store, before.id), { checkpointId: before.id, snapshot: before.snapshot });
  const plan = restoreSpineCheckpoint(store, before.id, { expectedRev: 6, surfaces: ['tui', 'mail', 'email'] });
  assert.deepEqual(plan.snapshot.doc, before.snapshot.doc);
  assert.deepEqual(plan.snapshot.bindings, before.snapshot.bindings);
  assert.deepEqual(plan.snapshot.surfaces, { email: { rev: 6 }, tui: { rev: 6 } });
  assert.deepEqual(store, storeOf(before, after));
  assertFrozen(plan);
  store.entries[0].snapshot.surfaces.email.rev = 88;
  assert.equal(plan.snapshot.surfaces.email.rev, 6);
});

test('refuses invalid IDs, expectations, and surface filters without changing the store', () => {
  const input = state(), checkpoint = createSpineCheckpoint({ ...input, surfaces: { web: { rev: 7 } } }, 'Web');
  const store = storeOf(checkpoint);
  for (const id of ['', null, 7]) {
    assert.throws(() => restoreSpineCheckpoint(store, invalid(id)), /checkpointId/);
  }
  assert.throws(() => restoreSpineCheckpoint(store, 'missing'), /unknown checkpoint/);
  assert.throws(() => restoreSpineCheckpoint(store, checkpoint.id, { expectedRev: 8 }), /revision mismatch/);
  for (const surfaces of [[], ['tui'], ['pdf'], 'web', null]) {
    assert.throws(() => restoreSpineCheckpoint(store, checkpoint.id, { surfaces: invalid(surfaces) }),
      /Tier-1 surface|standard array/);
  }
});

test('validates every stored revision and fingerprint before returning a plan', () => {
  const chosen = saved();
  const cases = /** @type {const} */ ([
    [(entry) => { entry.snapshot.doc.rev++; }, /revision must match/],
    [(entry) => { entry.snapshot.surfaces.tui.rev++; }, /revision must match/],
    [(entry) => { entry.snapshot.doc.fields.at(-1).value = 'Changed'; }, /fingerprint mismatch/],
  ]);
  for (const [edit, reason] of cases) {
    const damaged = jsonCopy(saved(8));
    edit(damaged);
    const store = storeOf(chosen, damaged), before = jsonCopy(store);
    assert.throws(() => restoreSpineCheckpoint(store, chosen.id, { surfaces: ['web'] }), reason);
    assert.throws(() => pruneSpineCheckpoints(store, { keep: 1 }), reason);
    assert.deepEqual(store, before);
  }
  assert.throws(() => restoreSpineCheckpoint(storeOf(chosen, chosen), chosen.id), /duplicate checkpoint/);
});

test('prunes by newest unpinned count plus inclusive age and keeps all pinned checkpoints', () => {
  const pinnedOld = saved(2, 1, true), outside = saved(3, 69);
  const tiedEarlier = saved(4, 70), latestPin = saved(5, 120, true), tiedLater = saved(6, 70);
  const store = storeOf(tiedEarlier, latestPin, outside, tiedLater, pinnedOld);
  const ids = (result) => result.entries.map(({ id }) => id);
  const policy = { keep: 1, maxAgeMs: 30, now: 100 };
  const pruned = pruneSpineCheckpoints(store, policy);
  assert.deepEqual(ids(pruned), [tiedEarlier.id, latestPin.id, tiedLater.id, pinnedOld.id]);
  assert.deepEqual(ids(pruneSpineCheckpoints(store, { keep: 1 })), [latestPin.id, tiedLater.id, pinnedOld.id]);
  assert.deepEqual(ids(pruneSpineCheckpoints(store, { keep: 0 })), [latestPin.id, pinnedOld.id]);
  assert.deepEqual(ids(pruneSpineCheckpoints(store, { now: 100, maxAgeMs: 30 })), ids(pruned));
  assert.deepEqual(ids(store), [tiedEarlier.id, latestPin.id, outside.id, tiedLater.id, pinnedOld.id]);
  assertFrozen(pruned);
});

test('refuses structural slots, duplicate attachments, and invalid field references', () => {
  const input = state(), binding = input.bindings[0];
  for (const slot of ['items', 'constructor', 0]) {
    assert.throws(() => createSpineCheckpoint({ ...input, bindings: [{ ...binding, slot }] }, 'First'),
      /binding slot/);
  }
  const field = input.doc.fields[0];
  for (const fields of [[field, field], [field, { ...field, name: 'story' }], [{ ...field, value: 12 }]]) {
    assert.throws(() => createSpineCheckpoint({ ...input, doc: { ...input.doc, fields } }, 'First'), /doc.fields/);
  }
  for (const bindings of [
    [binding, binding],
    [{ ...binding, field: 'story.missing' }],
    [{ ...binding, mode: 'media' }],
    [{ ...binding, fallback: { text: 'Other' } }],
  ]) {
    assert.throws(() => createSpineCheckpoint({ ...input, bindings }, 'First'), /bindings/);
  }
});

test('refuses invalid revisions, labels, options, store values, and retention policies', () => {
  for (const rev of [-1, '7', 7.2, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => createSpineCheckpoint(state(invalid(rev)), 'First'), /doc.rev/);
  }
  assert.throws(() => createSpineCheckpoint(null, 'First'), /record/);
  assert.throws(() => restoreSpineCheckpoint([], 'missing'), /store/);
  for (const options of [{ pinned: 1 }, { createdAt: -1 }, null]) {
    assert.throws(() => createSpineCheckpoint(state(), 'First', invalid(options)), TypeError);
  }
  for (const policy of [null, {}, { keep: '2' }, { maxAgeMs: 2 }, { now: 4, maxAgeMs: -1 }]) {
    assert.throws(() => pruneSpineCheckpoints(storeOf(saved()), invalid(policy)), /policy/);
  }
});

test('refuses accessors and invalid data properties without evaluating slots', () => {
  let calls = 0;
  const get = () => { calls++; throw new Error('accessor executed'); };
  const getter = (key, value = {}) => Object.defineProperty(value, key, { get, enumerable: true });
  const checkpoint = saved(), store = storeOf(checkpoint);
  const circular = { rev: 7, self: null };
  circular.self = circular;
  for (const surfaces of [
    getter('web'), { web: getter('rev') }, { web: getter('0', [7]) },
    { web: Object.defineProperty({ rev: 7 }, 'proof', { value: 1 }) },
    { web: { rev: 7, [Symbol('proof')]: 1 } }, { web: circular },
    { web: Object.defineProperty({ rev: 7 }, 'proof', { set: get, enumerable: true }) },
  ]) {
    assert.throws(() => createSpineCheckpoint({ ...state(), surfaces }, 'First'), TypeError);
  }
  assert.throws(() => createSpineCheckpoint(state(), 'First', getter('pinned')), /data properties/);
  assert.throws(() => restoreSpineCheckpoint(getter('entries', { version: 1 }), checkpoint.id), /data properties/);
  assert.throws(() => restoreSpineCheckpoint(store, checkpoint.id, getter('surfaces')), /data properties/);
  assert.throws(() => pruneSpineCheckpoints(store, getter('keep')), /data properties/);
  assert.equal(calls, 0);
});

test('accepts null prototypes and refuses custom or inherited inputs', () => {
  const nullRecord = (members) => Object.assign(Object.create(null), members);
  const input = state();
  assert.deepEqual(createSpineCheckpoint(nullRecord({ ...input, doc: nullRecord(input.doc) }), 'First',
    nullRecord({ pinned: false })), createSpineCheckpoint(input, 'First'));
  let calls = 0;
  const proto = { get rev() { calls++; return 7; } };
  const customDoc = Object.assign(Object.create(proto), { id: 'article', fields: input.doc.fields });
  assert.throws(() => createSpineCheckpoint({ ...input, doc: customDoc }, 'First'), /plain record/);
  assert.throws(() => createSpineCheckpoint(input, 'First', Object.create({ pinned: true })), /plain record/);
  assert.equal(calls, 0);
});

test('rejects sparse or decorated arrays and array subclasses at each boundary', () => {
  class Rows extends Array {}
  const sparse = Array(1_000_000);
  const sparseWithEnds = Array(1_000_000);
  sparseWithEnds[0] = sparseWithEnds[999_999] = 'web';
  const masked = [, 'web'];
  Object.defineProperty(masked, 'proof', { value: 'web', enumerable: true });
  let calls = 0;
  const accessor = Object.defineProperty(['web'], '0', { get() { calls++; return 'web'; } });
  const entry = saved();
  for (const malformed of [sparse, sparseWithEnds, masked, new Rows('web'), accessor]) {
    const input = state();
    assert.throws(() => createSpineCheckpoint({ ...input, bindings: malformed }, 'First'), /array|data properties/);
    assert.throws(() => restoreSpineCheckpoint({ version: 1, entries: malformed }, entry.id), /array|data properties/);
    assert.throws(() => restoreSpineCheckpoint(storeOf(entry), entry.id, { surfaces: malformed }),
      /array|data properties/);
  }
  assert.equal(calls, 0);
});
