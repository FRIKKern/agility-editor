import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWebToMail, verifyMailIntegrity } from '../ops/mail-transform.js';
import { transformWebToTui, verifyTuiSurfaceIntegrity } from '../ops/tui-transform.js';
import {
  createTasteJournal, currentTaste, recordTasteIteration, restoreTasteIteration, rollbackTaste, TasteJournalError,
} from './taste-journal.js';

const sourceRev = 'rev-7';
const surface = 'mail';
const web = () => ({
  type: /** @type {const} */ ('section'), id: 'lead', blocks: [
    { id: 'title', type: 'heading', heading: 'Island field notes', level: 1,
      binding: { field: 'story.title', mode: /** @type {const} */ ('text') } },
    { id: 'arrival', type: 'paragraph', text: 'Arrive by ferry.' },
  ],
});
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'page', fields: [{ name: 'story.title', type: 'string', title: 'Story title' }] };
const context = { schema, doc: { story: { title: 'Island field notes' } } };
const safeMail = () => transformWebToMail(web(), context);
const start = () => createTasteJournal({ sourceRev, surface, checkpoint: safeMail() });
const variant = (space = 2) => ({ ...safeMail(), presentation: { space, flourish: ['edge-stitch'] } });

/** @typedef {ReturnType<typeof start>} Journal */
/** @param {Journal} journal @param {string} id @param {unknown} [candidate]
 * @param {Partial<Parameters<typeof recordTasteIteration>[1]>} [overrides]
 */
const record = (journal, id, candidate = variant(), overrides = {}) => recordTasteIteration(journal, {
  basedOn: journal.head, id, candidate, translation: { ok: true, violations: [] },
  comparison: { decision: 'use-stage-2' }, ...overrides,
});
const refuses = (run, code) => assert.throws(run, { name: TasteJournalError.name, code });

test('Stage 1 captures the full deterministic Mail projection, including bindings and copy', () => {
  const checkpoint = safeMail();
  const journal = createTasteJournal({ sourceRev, surface, checkpoint });
  assert.deepEqual(journal.head, { sourceRev, surface, version: 0 });
  assert.deepEqual(journal.entries, []);
  assert.deepEqual(currentTaste(journal), { stage: 1, id: null, ir: checkpoint });
  assert.notEqual(currentTaste(journal).ir, checkpoint);
  assert.equal(rollbackTaste(journal), journal);

  checkpoint.chunks[0].nodes[0].content.heading = 'Changed after capture';
  checkpoint.chunks[0].nodes[0].boundFields[0].field.name = 'story.other';
  const restored = currentTaste(journal).ir;
  assert.deepEqual(restored, safeMail());
  assert.deepEqual(verifyMailIntegrity(web(), restored, context), { ok: true, findings: [] });
  assert.ok(Object.isFrozen(journal));
  assert.ok(Object.isFrozen(journal.head));
  assert.ok(Object.isFrozen(journal.entries));
});

test('approved snapshots can be selected, rolled back and restored without rewriting the journal', () => {
  const first = start();
  const a = record(first, 'spaced', variant(2));
  const b = record(a, 'roomy', variant(4));
  const rolled = rollbackTaste(b);
  const reapplied = restoreTasteIteration(rolled, 'spaced');

  assert.deepEqual(currentTaste(a), { stage: 2, id: 'spaced', ir: variant(2) });
  assert.deepEqual(currentTaste(b), { stage: 2, id: 'roomy', ir: variant(4) });
  assert.deepEqual(currentTaste(rolled), { stage: 1, id: null, ir: safeMail() });
  assert.equal(reapplied.checkpoint, first.checkpoint);
  assert.deepEqual(currentTaste(reapplied), currentTaste(a));
  assert.deepEqual(reapplied.entries.slice(0, 2), b.entries);
  assert.deepEqual(reapplied.entries.slice(2), [{ kind: 'rollback' }, { kind: 'restore', id: 'spaced' }]);
  assert.equal(reapplied.head.version, 4);
  assert.equal(rollbackTaste(rolled), rolled);
  assert.equal(restoreTasteIteration(reapplied, 'spaced'), reapplied);
  assert.deepEqual(currentTaste(restoreTasteIteration(reapplied, 'roomy')), currentTaste(b));
});

test('an iteration needing refinement is archived while the active projection stays in place', () => {
  const checkpoint = start();
  const candidate = variant(5);
  const comparison = { decision: 'refine-stage-2', comparisons: [{ kin: 'sheet', aspect: { preserved: false } }] };
  const draft = record(checkpoint, 'draft', candidate, { comparison });
  assert.deepEqual(currentTaste(draft), currentTaste(checkpoint));
  assert.deepEqual(draft.entries[0], { kind: 'iteration', id: 'draft', candidate,
    translation: { ok: true, violations: [] }, comparison, decision: 'refine-stage-2' });

  const approved = record(draft, 'accepted');
  const later = record(approved, 'try-again', candidate, { comparison });
  assert.deepEqual(currentTaste(later), currentTaste(approved));
  refuses(() => restoreTasteIteration(later, 'draft'), 'iteration');
  refuses(() => restoreTasteIteration(later, 'try-again'), 'iteration');
});

test('a translation violation restores Stage 1 even when the visual result would accept the candidate', () => {
  const approved = record(start(), 'accepted');
  const candidate = variant();
  const heading = candidate.chunks[0].nodes[0];
  delete heading.content.heading;
  delete heading.content.binding;
  heading.boundFields.length = 0;
  const translation = { ok: false, violations: [{ code: 'binding-lost' }, { code: 'text-lost' }] };
  const rolled = record(approved, 'missing-content', candidate, { translation });
  assert.deepEqual(rolled.entries[1], { kind: 'iteration', id: 'missing-content', candidate, translation,
    comparison: { decision: 'use-stage-2' }, decision: 'rollback-to-stage-1' });
  assert.deepEqual(currentTaste(rolled), { stage: 1, id: null, ir: safeMail() });
  assert.equal(verifyMailIntegrity(web(), currentTaste(rolled).ir, context).ok, true);
  refuses(() => restoreTasteIteration(rolled, 'missing-content'), 'iteration');
  assert.deepEqual(currentTaste(restoreTasteIteration(rolled, 'accepted')), currentTaste(approved));
});

test('a visual regression restores the checkpoint for a real TUI projection', () => {
  const checkpoint = transformWebToTui(web());
  const initial = createTasteJournal({ sourceRev, surface: 'tui', checkpoint });
  const accepted = { ...checkpoint, presentation: { flourish: ['cell-stitch'] } };
  const current = record(initial, 'with-stitch', accepted);
  const clipped = structuredClone(accepted);
  clipped.nodes[0].area[2] += 1;
  const comparison = { decision: 'rollback-to-stage-1', comparisons: [
    { kin: 'compact', decision: 'rollback-to-stage-1', issues: [{ check: 'legibility', code: 'clipped-content' }] },
  ] };
  const rolled = record(current, 'clipped', clipped, { comparison });
  const restored = currentTaste(rolled);
  assert.deepEqual(restored, { stage: 1, id: null, ir: checkpoint });
  assert.deepEqual(verifyTuiSurfaceIntegrity(/** @type {typeof checkpoint} */ (/** @type {unknown} */ (restored.ir))),
    []);
  assert.deepEqual(rolled.entries[1], { kind: 'iteration', id: 'clipped', candidate: clipped,
    translation: { ok: true, violations: [] }, comparison, decision: 'rollback-to-stage-1' });
  refuses(() => restoreTasteIteration(rolled, 'clipped'), 'iteration');
});

test('candidate and review snapshots are detached and deeply immutable', () => {
  const candidate = variant();
  const translation = { ok: true, violations: [] };
  const comparison = { decision: 'use-stage-2', comparisons: [{ kin: 'sheet', issues: [] }] };
  const journal = record(start(), 'reviewed', candidate, { translation, comparison });
  candidate.presentation.flourish.length = 0;
  candidate.chunks[0].nodes[0].boundFields.length = 0;
  translation.ok = false;
  comparison.comparisons[0].kin = 'compact';

  const entry = journal.entries[0];
  assert.ok(entry.kind === 'iteration');
  assert.deepEqual(currentTaste(journal).ir, variant());
  assert.deepEqual(entry.translation, { ok: true, violations: [] });
  assert.deepEqual(entry.comparison.comparisons, [{ kin: 'sheet', issues: [] }]);
  assert.ok(Object.isFrozen(entry));
  assert.ok(Object.isFrozen(entry.translation.violations));
  assert.ok(Array.isArray(entry.comparison.comparisons));
  assert.ok(Object.isFrozen(entry.comparison.comparisons[0]));
  const presentation = /** @type {ReturnType<typeof variant>['presentation']} */ (entry.candidate.presentation);
  assert.ok(Object.isFrozen(presentation.flourish));
  assert.ok(Array.isArray(journal.checkpoint.chunks));
  assert.ok(Object.isFrozen(journal.checkpoint.chunks[0]));
});

test('reviews are fenced by the exact head, including after rollback, restore, and divergent edits', () => {
  const initial = start();
  const a = record(initial, 'a');
  const b = record(initial, 'b');
  const rolled = rollbackTaste(a);
  const restored = restoreTasteIteration(rolled, 'a');
  const fresh = createTasteJournal({ sourceRev: 'rev-8', surface, checkpoint: variant(8) });
  const otherSurface = createTasteJournal({ sourceRev, surface: 'tui', checkpoint: transformWebToTui(web()) });
  assert.deepEqual(a.head, b.head);
  /** @type {[Journal, Journal['head']][]} */
  const staleReviews = [
    [a, initial.head], [b, a.head], [rolled, a.head], [restored, a.head], [fresh, initial.head],
    [otherSurface, initial.head],
  ];
  for (const [journal, basedOn] of staleReviews) {
    refuses(() => record(journal, 'stale', variant(), { basedOn }), 'stale');
  }
  assert.equal(record(restored, 'fresh').head.version, 4);
  assert.deepEqual(currentTaste(fresh), { stage: 1, id: null, ir: variant(8) });
});

test('invalid reviews and iteration ids leave the current head usable', () => {
  const journal = record(start(), 'approved');
  const before = structuredClone(journal);
  refuses(() => record(journal, 'approved'), 'iteration');
  refuses(() => record(journal, ' '), 'iteration');
  refuses(() => restoreTasteIteration(journal, 'missing'), 'iteration');
  refuses(() => record(journal, 'pending', variant(), { translation: { ok: true } }), 'review');
  refuses(() => record(journal, 'pending', variant(), { translation: { ok: false, violations: [] } }), 'review');
  refuses(() => record(journal, 'pending', variant(), { translation: { ok: true, violations: ['binding-lost'] } }),
    'review');
  refuses(() => record(journal, 'pending', variant(), { comparison: { decision: 'approve' } }), 'review');
  assert.deepEqual(journal, before);
  assert.equal(currentTaste(record(journal, 'pending')).id, 'pending');
});

test('empty and lossy snapshots are refused without reading accessors or changing journal state', () => {
  const journal = start();
  const circular = { self: null };
  circular.self = circular;
  const accessor = { get content() { assert.fail('snapshot invoked an accessor'); return null; } };
  const sparse = { blocks: Array(1) };
  const hidden = Object.defineProperty({ blocks: [] }, 'metadata', { value: 1 });
  for (const data of [null, {}, [], circular, accessor, sparse, hidden, { field: undefined }, { score: NaN }]) {
    refuses(() => createTasteJournal({ sourceRev, surface, checkpoint: data }), 'data');
    refuses(() => record(journal, 'attempt', data), 'data');
  }
  refuses(() => createTasteJournal({ sourceRev: '', surface, checkpoint: safeMail() }), 'scope');
  refuses(() => createTasteJournal({ sourceRev, surface: ' ', checkpoint: safeMail() }), 'scope');
  assert.deepEqual(journal.entries, []);
  assert.deepEqual(currentTaste(journal), { stage: 1, id: null, ir: safeMail() });
});
