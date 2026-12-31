import assert from 'node:assert/strict';
import test from 'node:test';
import { createTasteJournal, currentTaste, recordTasteIteration } from '../history/taste-journal.js';
import { transformWebToMail } from '../ops/mail-transform.js';
import { transformWebToTui } from '../ops/tui-transform.js';
import { getShellProfile, planShellSwitch } from './shell-profile.js';
import { planPreviewStage, planSurfaceSwitch } from './surface-switcher.js';
import { evaluateTasteTranslation } from './taste-translate.js';

const sourceRev = 'rev-7';
const field = 'story.title';
const binding = Object.freeze({ field, mode: /** @type {const} */ ('text') });

/** @template T @param {T} value @returns {T} */
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

const web = freeze({
  id: 'story', type: /** @type {const} */ ('section'), blocks: [
    { id: 'title', type: 'heading', heading: 'Ferry schedule', level: 1, binding,
      intent: { readingGroup: 'opening', priority: 1 } },
    { id: 'intro', type: 'paragraph', text: 'Depart at dawn.' },
    { id: 'summary', type: 'paragraph', text: 'Ferry schedule', binding,
      intent: { readingGroup: 'opening', priority: 2 } },
    { id: 'links', type: 'cards', items: [{ title: 'Routes' }] },
  ],
});
const mail = freeze(transformWebToMail(web, {
  schema: { type: 'story', fields: [{ name: field, type: 'string', title: 'Title' }] },
}));
const tui = freeze(transformWebToTui(web));
const start = freeze({
  surface: /** @type {const} */ ('web'), selected: ['links', 'title', 'title', 'summary', 'absent'],
  inspector: { blockId: 'title' }, scrollProgress: 0.375,
});
const focus = { blockId: 'title', field, readOnly: false };

test('Web, both Email aliases and TUI preserve view intent and project reading order', () => {
  for (const surface of /** @type {const} */ (['email', 'mail'])) {
    const email = planSurfaceSwitch(web, start, freeze({ surface }), { sourceRev, checkpoint: mail });
    assert.equal(email.doc, web);
    assert.equal(email.from, getShellProfile('page-builder'));
    assert.equal(email.to, getShellProfile('email-composer'));
    assert.equal(email.state.surface, 'email');
    assert.deepEqual(email.selection, ['summary', 'title', 'links']);
    assert.deepEqual(email.inspectorFocus, focus);
    assert.deepEqual(email.scrollAnchor, { blockId: 'title', index: 1, offset: 0.5 });
    assert.deepEqual(email.adaptations, [{ kind: 'layout-projection', from: 'freeform-grid', to: 'linear-flow',
      strategy: 'reading-order' }]);

    const terminal = planSurfaceSwitch(web, freeze(email.state), { surface: 'tui' }, { sourceRev, checkpoint: tui });
    assert.equal(terminal.to, getShellProfile('tui-workspace'));
    assert.deepEqual(terminal.selection, ['title', 'summary', 'links']);
    assert.deepEqual(terminal.inspectorFocus, focus);
    assert.deepEqual(terminal.scrollAnchor, { blockId: 'intro', index: 1, offset: 0.5 });
    const back = planSurfaceSwitch(web, terminal.state, terminal.reverse, { sourceRev, checkpoint: mail });
    assert.deepEqual(back.state, email.state);
    assert.deepEqual(back.selection, email.selection);

    const page = planSurfaceSwitch(web, terminal.state, terminal.recovery.web, { sourceRev, checkpoint: web });
    assert.equal(page.to, getShellProfile('page-builder'));
    assert.deepEqual(page.warnings, []);
  }
});

test('anchors and selection survive a shorter projection', () => {
  const checkpoint = freeze({ blocks: [web.blocks[1], web.blocks[2]] });
  const email = planSurfaceSwitch(web, start, { surface: 'email' }, { sourceRev, checkpoint });
  assert.deepEqual(email.selection, ['summary']);
  assert.deepEqual(email.state.selected, ['title', 'summary', 'links']);
  assert.deepEqual(email.scrollAnchor, { blockId: 'intro', index: 0, offset: 0.75 });
  assert.deepEqual(email.inspectorFocus, { blockId: 'summary', field, readOnly: false });

  const page = planSurfaceSwitch(web, email.state, email.reverse, { sourceRev, checkpoint: web });
  assert.deepEqual(page.selection, ['title', 'summary', 'links']);
  assert.deepEqual(page.scrollAnchor, { blockId: 'intro', index: 1, offset: 0.5 });
  assert.deepEqual(page.inspectorFocus, focus);
});

test('inspector lookup falls back to another binding or a block', () => {
  const unbound = { id: 'title', type: 'heading', heading: 'Ferry schedule' };
  const checkpoint = freeze({ blocks: [unbound, web.blocks[2]] });
  const current = { ...start, selected: ['title'] };
  const alternate = planSurfaceSwitch(web, current, { surface: 'tui' }, { sourceRev, checkpoint });
  assert.deepEqual(alternate.selection, ['title']);
  assert.deepEqual(alternate.inspectorFocus, { blockId: 'summary', field, readOnly: false });

  const noBinding = planSurfaceSwitch(web, alternate.state, { surface: 'mail' }, {
    sourceRev, checkpoint: freeze({ blocks: [unbound] }),
  });
  assert.deepEqual(noBinding.inspectorFocus, { blockId: 'title', field: null, readOnly: false });
  const restored = planSurfaceSwitch(web, noBinding.state, noBinding.recovery.web, { sourceRev, checkpoint: web });
  assert.deepEqual(restored.inspectorFocus, focus);

  const fieldOnly = planSurfaceSwitch(web, { surface: 'web', inspector: { field } }, {}, {
    sourceRev, checkpoint: web,
  });
  assert.deepEqual(fieldOnly.inspectorFocus, focus);
  const closed = planSurfaceSwitch(web, { surface: 'web', selected: ['title'] }, {}, { sourceRev, checkpoint: web });
  assert.equal(closed.inspectorFocus, null);
});

test('shell warnings cover unavailable actions, blocks and bindings', () => {
  const constrained = freeze({ sections: [{ id: 'section-1', blocks: [
    { id: 'group', type: 'cards', blocks: [web.blocks[0]] },
  ] }] });
  const current = { ...start, selected: ['group', 'title'] };
  const email = planSurfaceSwitch(constrained, current, { surface: 'mail' }, { sourceRev, checkpoint: constrained });
  const terminal = planSurfaceSwitch(constrained, email.state, { surface: 'tui' }, {
    sourceRev, checkpoint: constrained,
  });
  assert.deepEqual(email.warnings, [
    ...planShellSwitch(constrained, 'page-builder', 'email-composer').warnings,
    { code: 'capability-unavailable', capability: 'inlineNewField',
      message: 'This action is unavailable in the active shell.' },
  ]);
  assert.deepEqual(terminal.warnings, planShellSwitch(constrained, 'email-composer', 'tui-workspace').warnings);
  for (const plan of [email, terminal]) {
    assert.deepEqual(plan.selection, ['group', 'title']);
    assert.deepEqual(plan.inspectorFocus, { ...focus, readOnly: true });
    const codes = plan.warnings.slice(0, 2).map(({ code }) => code);
    assert.deepEqual(codes, ['block-kind-unavailable', 'binding-read-only']);
  }
  const recovered = planSurfaceSwitch(constrained, terminal.state, terminal.recovery.web, {
    sourceRev, checkpoint: constrained,
  });
  assert.deepEqual(recovered.inspectorFocus, focus);
  assert.deepEqual(recovered.warnings, []);
});

test('an empty reading order and scroll endpoints resolve cleanly', () => {
  const empty = planSurfaceSwitch(web, start, { surface: 'email' }, { sourceRev, checkpoint: { blocks: [] } });
  assert.deepEqual(empty.selection, []);
  assert.equal(empty.inspectorFocus, null);
  assert.equal(empty.scrollAnchor, null);

  const top = planSurfaceSwitch(web, { ...start, scrollProgress: -1 }, {}, { sourceRev, checkpoint: web });
  assert.deepEqual(top.scrollAnchor, { blockId: 'title', index: 0, offset: 0 });
  const end = planSurfaceSwitch(web, { ...start, scrollProgress: 1 }, {}, { sourceRev, checkpoint: web });
  assert.deepEqual(end.scrollAnchor, { blockId: 'links', index: 3, offset: 1 });
});

const journal = createTasteJournal({ sourceRev, surface: 'mail', checkpoint: mail });
const candidate = freeze({ ...web, surface: 'mail', adaptations: [], presentation: { spacing: 2 } });
const translation = evaluateTasteTranslation(web, candidate, 'mail');
const accepted = recordTasteIteration(journal, {
  basedOn: journal.head, id: 'roomy', candidate, translation, comparison: { decision: 'use-stage-2' },
});

test('an approved taste preview can switch to its checkpoint and back', () => {
  assert.deepEqual(translation, { ok: true, violations: [] });
  const inputs = freeze({ sourceRev, checkpoint: mail, taste: accepted });
  const email = planSurfaceSwitch(web, start, { surface: 'email' }, inputs);
  const taste = planSurfaceSwitch(web, email.state, { surface: 'mail', stage: 2 }, inputs);
  assert.equal(taste.state.stage, 2);
  assert.equal(taste.preview.ir, currentTaste(accepted).ir);
  assert.deepEqual(taste.selection, ['title', 'summary', 'links']);
  assert.deepEqual(taste.inspectorFocus, focus);
  assert.deepEqual(taste.scrollAnchor, { blockId: 'intro', index: 1, offset: 0.5 });

  const safe = planSurfaceSwitch(web, taste.state, taste.recovery.checkpoint, inputs);
  assert.deepEqual(safe.state, email.state);
  assert.deepEqual(safe.selection, email.selection);
  assert.deepEqual(safe.inspectorFocus, email.inspectorFocus);
  assert.deepEqual(safe.scrollAnchor, email.scrollAnchor);
  assert.equal(safe.preview.ir, mail);
  assert.equal(safe.preview.reason, null);
  const restored = planSurfaceSwitch(web, safe.state, safe.reverse, inputs);
  assert.deepEqual(restored.preview, taste.preview);

  const terminal = planSurfaceSwitch(web, taste.state, { surface: 'tui' }, { sourceRev, checkpoint: tui });
  assert.deepEqual(terminal.preview, { stage: 1, ir: tui, reason: null });
});

test('selecting Stage 1 uses the existing checkpoint without reading the taste artifact', () => {
  const preview = planPreviewStage('mail', 1, {
    sourceRev, checkpoint: mail,
    get taste() { return assert.fail('Stage 1 read the taste artifact'); },
  });
  assert.deepEqual(preview, { stage: 1, ir: mail, reason: null });
});

test('Stage 2 without a taste artifact stays at Stage 1 and reports a missing candidate', () => {
  for (const taste of [undefined, journal]) {
    const plan = planSurfaceSwitch(web, start, { surface: 'email', stage: 2 }, { sourceRev, checkpoint: mail, taste });
    assert.deepEqual(plan.preview, { stage: 1, ir: mail, reason: 'missing-taste' });
    assert.equal(plan.preview.ir, mail);
    assert.equal(plan.state.stage, 1);
    assert.deepEqual(plan.inspectorFocus, focus);
  }
});

test('a stale revision uses the newly supplied checkpoint and preserves focus', () => {
  const checkpoint = freeze({ ...mail, revision: 'rev-8' });
  const plan = planSurfaceSwitch(web, { ...start, surface: 'mail', stage: 2 }, {}, {
    sourceRev: 'rev-8', checkpoint, taste: accepted,
  });
  assert.deepEqual(plan.preview, { stage: 1, ir: checkpoint, reason: 'stale-revision' });
  assert.equal(plan.preview.ir, checkpoint);
  assert.equal(plan.state.stage, 1);
  assert.deepEqual(plan.inspectorFocus, focus);
  assert.deepEqual(plan.scrollAnchor, { blockId: 'title', index: 1, offset: 0.5 });
});

test('a candidate for another surface cannot replace the current checkpoint', () => {
  const plan = planSurfaceSwitch(web, start, { surface: 'tui', stage: 2 }, {
    sourceRev, checkpoint: tui, taste: accepted,
  });
  assert.deepEqual(plan.preview, { stage: 1, ir: tui, reason: 'wrong-surface' });
});

test('translation or visual rejection selects Stage 1 even after an earlier acceptance', () => {
  const broken = { ...candidate, blocks: candidate.blocks.slice(1) };
  const rejectedTranslation = evaluateTasteTranslation(web, broken, 'mail');
  assert.equal(rejectedTranslation.ok, false);

  for (const review of [
    { candidate: broken, translation: rejectedTranslation, comparison: { decision: 'use-stage-2' } },
    { candidate, translation, comparison: { decision: 'rollback-to-stage-1' } },
  ]) {
    const taste = recordTasteIteration(accepted, { basedOn: accepted.head, id: 'regression', ...review });
    const plan = planSurfaceSwitch(web, { ...start, surface: 'email', stage: 2 }, { stage: 2 }, {
      sourceRev, checkpoint: mail, taste,
    });
    assert.deepEqual(plan.preview, { stage: 1, ir: mail, reason: 'rejected-taste' });
    assert.equal(plan.preview.ir, mail);
    assert.equal(plan.state.stage, 1);
    assert.deepEqual(plan.inspectorFocus, focus);
  }
});
