import assert from 'node:assert/strict';
import test from 'node:test';
import { compareStageCandidates, isSafePromotion, scoreTasteCandidate } from './taste-rubric.mjs';

/** @typedef {Parameters<typeof compareStageCandidates>[0]} Stage */
/** @typedef {keyof Stage['surfaces']} SurfaceToken */

function snapshot(breathingRoom, density) {
  return {
    blocks: [
      { id: 'title', kind: 'heading', level: 1,
        bindings: [{ field: 'doc.title', mode: 'text', value: 'Trail notes' }] },
      { id: 'summary', kind: 'paragraph' },
      { id: 'details', kind: 'heading', level: 2 },
      { id: 'entry', kind: 'paragraph', bindings: [{ field: 'doc.stats', value: { count: 0, active: false } }] },
    ],
    bindings: [{ field: 'doc.language', value: 'en' }],
    visual: { breathingRoom, density },
  };
}

/** @param {SurfaceToken} checkpointMail @param {SurfaceToken} candidateMail @returns {[Stage, Stage]} */
function pair(checkpointMail = 'mail', candidateMail = 'email') {
  return [
    { stage: 1, checkpointId: 'page-r3', surfaces: {
      web: snapshot(0.11, 0.85), [checkpointMail]: snapshot(0.08, 0.9), tui: snapshot(0.06, 0.93),
    } },
    { stage: 2, checkpointId: 'page-r3', surfaces: {
      web: snapshot(0.3, 0.55), [candidateMail]: snapshot(0.28, 0.6), tui: snapshot(0.18, 0.72),
    } },
  ];
}

/** @param {[Stage, Stage]} stages @param {string} code @param {string} [surface] */
function assertHeld(stages, code, surface) {
  const result = compareStageCandidates(...stages);
  assert.equal(result.verdict, 'hold-at-checkpoint');
  assert.equal(isSafePromotion(...stages), false);
  assert.ok(result.blockingReasons.some((reason) => reason.code === code && reason.surface === surface),
    JSON.stringify(result.blockingReasons));
  return result;
}

test('clean Stage 2 improves across Tier 1 and returns deterministic scores without changing its inputs', () => {
  const stages = pair();
  const original = structuredClone(stages);
  const result = compareStageCandidates(...stages);
  assert.equal(result.verdict, 'promote');
  assert.equal(result.rollbackSafe, true);
  assert.deepEqual(result.blockingReasons, []);
  assert.equal(isSafePromotion(...stages), true);
  assert.deepEqual(Object.keys(result.surfaces), ['web', 'mail', 'tui']);
  for (const card of Object.values(result.surfaces)) {
    assert.deepEqual(card.scores, {
      hierarchy: 100, bindingFidelity: 100, readingOrder: 100, breathingRoom: 100, densityBalance: 100,
    });
    assert.equal(card.verdict, 'promote');
    assert.equal(card.rollbackSafe, true);
    assert.ok(card.visualDelta > 0);
  }
  assert.deepEqual(result, compareStageCandidates(...stages));
  assert.deepEqual(stages, original);
});

test('mail and email are interchangeable in either stage and in a direct surface query', () => {
  const stages = pair();
  const other = pair('email', 'mail');
  assert.deepEqual(scoreTasteCandidate(...stages, 'mail'), scoreTasteCandidate(...stages, 'email'));
  assert.deepEqual(compareStageCandidates(...stages), compareStageCandidates(...other));
  assert.equal(isSafePromotion(...other), true);
});

test('two keys for the same mail surface make the evidence ambiguous', () => {
  const stages = pair();
  stages[1].surfaces.mail = snapshot(0.28, 0.6);
  const result = assertHeld(stages, 'ambiguous-mail-snapshot', 'mail');
  assert.deepEqual(result.surfaces.mail.blockingReasons, [
    { code: 'ambiguous-mail-snapshot', surface: 'mail', stage: 2 },
  ]);
});

test('a critical field drop on email holds despite the best possible visual score', () => {
  const stages = pair();
  stages[1].surfaces.email.blocks[0].bindings = [];
  const result = assertHeld(stages, 'missing-binding', 'mail');
  assert.equal(result.rollbackSafe, false);
  const card = result.surfaces.mail;
  assert.equal(card.scores.breathingRoom, 100);
  assert.equal(card.scores.bindingFidelity, 67);
  assert.ok(card.visualDelta > 0);
  assert.deepEqual(card.blockingReasons, [
    { code: 'missing-binding', surface: 'mail', blockId: 'title', field: 'doc.title' },
  ]);
});

test('a correct field attached to the wrong block still counts as lost', () => {
  const stages = pair();
  const [title, summary] = stages[1].surfaces.web.blocks;
  summary.bindings = title.bindings;
  delete title.bindings;
  const result = assertHeld(stages, 'missing-binding', 'web');
  assert.deepEqual(result.surfaces.web.blockingReasons.map(({ code, blockId, field }) => [code, blockId, field]), [
    ['missing-binding', 'title', 'doc.title'],
    ['added-binding', 'summary', 'doc.title'],
  ]);
});

test('binding comparisons preserve typed and nested values while ignoring object key order', () => {
  const stages = pair();
  const row = stages[1].surfaces.tui.blocks[3].bindings[0];
  row.value = { active: false, count: 0 };
  assert.equal(isSafePromotion(...stages), true);
  row.value = { active: false, count: '0' };
  assertHeld(stages, 'changed-binding', 'tui');
});

test('document fields and binding mode or fallback changes remain protected', () => {
  const stages = pair();
  stages[1].surfaces.web.bindings = [];
  const binding = stages[1].surfaces.web.blocks[0].bindings[0];
  binding.mode = 'rich';
  binding.fallback = 'Fallback';
  const result = assertHeld(stages, 'missing-binding', 'web');
  assert.deepEqual(result.surfaces.web.blockingReasons, [
    { code: 'missing-binding', surface: 'web', field: 'doc.language' },
    { code: 'changed-binding', surface: 'web', blockId: 'title', field: 'doc.title' },
  ]);
});

test('invalid and duplicate document bindings fail closed', () => {
  const stages = pair();
  const [valid] = stages[0].surfaces.web.bindings;
  const cyclic = { child: null };
  cyclic.child = cyclic;
  stages[0].surfaces.web.bindings = [valid, valid, { field: 'doc.constructor' }, { field: 'doc.cycle', value: cyclic }];
  assert.deepEqual(assertHeld(stages, 'duplicate-binding', 'web').surfaces.web.blockingReasons, [
    { code: 'duplicate-binding', surface: 'web', stage: 1, field: 'doc.language' },
    { code: 'invalid-binding', surface: 'web', stage: 1 },
    { code: 'invalid-binding', surface: 'web', stage: 1 },
  ]);
});

test('explicit reading order takes precedence over block storage order and detects an inversion', () => {
  const stages = pair();
  const surface = stages[1].surfaces.tui;
  surface.readingOrder = surface.blocks.map(({ id }) => id);
  surface.blocks = [...surface.blocks].reverse();
  assert.equal(isSafePromotion(...stages), true);
  surface.readingOrder = ['entry', 'summary', 'details', 'title'];
  const result = assertHeld(stages, 'reading-order-inverted', 'tui');
  assert.equal(result.surfaces.tui.scores.readingOrder, 50);
});

test('an omitted block is reported separately from inversion and its bindings are accounted for', () => {
  const stages = pair();
  stages[1].surfaces.web.blocks = stages[1].surfaces.web.blocks.slice(0, -1);
  const result = assertHeld(stages, 'missing-block', 'web');
  assert.equal(result.surfaces.web.scores.readingOrder, 75);
  assert.deepEqual(result.surfaces.web.blockingReasons.map(({ code }) => code), ['missing-block', 'missing-binding']);
});

test('duplicate IDs and an invalid reading order cannot pass as complete evidence', () => {
  const stages = pair();
  const surface = stages[1].surfaces.tui;
  surface.blocks = [...surface.blocks, surface.blocks[0]];
  surface.readingOrder = ['title', 'summary', 'details', 'details'];
  const result = assertHeld(stages, 'invalid-reading-order', 'tui');
  assert.equal(result.surfaces.tui.scores.readingOrder, null);
  assert.ok(result.blockingReasons.some(({ code }) => code === 'invalid-block'));
});

test('semantic heading demotion lowers hierarchy without lowering reading-order parity', () => {
  const stages = pair();
  stages[1].surfaces.web.blocks[2].level = 3;
  const result = assertHeld(stages, 'changed-hierarchy', 'web');
  assert.equal(result.surfaces.web.scores.hierarchy, 75);
  assert.equal(result.surfaces.web.scores.readingOrder, 100);
});

test('lineage is required in both stages and must refer to the exact checkpoint', () => {
  const stages = pair();
  stages[1].checkpointId = 'page-r2';
  assertHeld(stages, 'checkpoint-lineage-mismatch', 'web');
  stages[1].checkpointId = ' ';
  assertHeld(stages, 'checkpoint-lineage-missing', 'mail');
  stages[1].checkpointId = 'page-r3';
  delete stages[0].checkpointId;
  assertHeld(stages, 'checkpoint-lineage-missing', 'tui');
  stages[0].checkpointId = 'page-r3';
  stages[0].stage = 2;
  assertHeld(stages, 'invalid-stage', 'web');
});

test('incomplete surface evidence and unsupported surfaces produce structured holds', () => {
  const stages = pair();
  stages[0].surfaces.web.blocks = [];
  delete stages[1].surfaces.tui;
  const result = assertHeld(stages, 'missing-snapshot', 'tui');
  assert.equal(result.surfaces.web.scores.hierarchy, null);
  const card = scoreTasteCandidate(...stages, /** @type {SurfaceToken} */ ('pdf'));
  assert.deepEqual(card.blockingReasons, [{ code: 'unsupported-surface' }]);
  assert.equal(card.verdict, 'hold-at-checkpoint');
});

test('invalid normalized visual measurements have no score and block promotion', () => {
  const stages = pair();
  stages[1].surfaces.tui.visual = { breathingRoom: NaN, density: 1.2 };
  const result = assertHeld(stages, 'invalid-visual-evidence', 'tui');
  assert.equal(result.surfaces.tui.scores.breathingRoom, null);
  assert.equal(result.surfaces.tui.visualDelta, null);
});

test('excess whitespace and sparse content can regress even as other surfaces gain', () => {
  const stages = pair();
  const surface = stages[1].surfaces.email;
  surface.visual = { breathingRoom: 1, density: 0 };
  const result = assertHeld(stages, 'visual-regression', 'mail');
  assert.equal(result.rollbackSafe, true);
  assert.ok(result.surfaces.mail.visualDelta < 0);
  assert.ok(result.surfaces.web.visualDelta > 0);
});

test('a tie retains Stage 1 until at least one surface improves', () => {
  const stages = pair();
  stages[1].surfaces = structuredClone(stages[0].surfaces);
  const result = assertHeld(stages, 'no-visual-improvement');
  assert.equal(result.rollbackSafe, true);
  stages[1].surfaces.tui.visual = { breathingRoom: 0.18, density: 0.72 };
  assert.equal(isSafePromotion(...stages), true);
});
