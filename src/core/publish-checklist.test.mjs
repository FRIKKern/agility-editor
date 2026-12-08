import assert from 'node:assert/strict';
import test from 'node:test';
import { createCheckpointStore, saveCheckpoint } from '../history/checkpoint-store.js';
import { auditUniversalA11y } from './a11y-audit.js';
import { buildPublishChecklist, evaluatePublishGate, summarizeBlockers } from './publish-checklist.js';
import { auditSurfaceParity } from './surface-parity.js';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */

function stageOne() {
  return {
    stage: 1,
    docId: 'story',
    doc: { sections: [{ id: 'intro', blocks: [
      { id: 'title', type: 'heading', level: 1, binding: { field: 'story.title', fallback: 'Welcome' } },
      { id: 'body', type: 'paragraph', text: 'Read the full story.' },
      { id: 'subscribe', type: 'button', label: 'Subscribe' },
    ] }] },
    schema: /** @type {DocSchema} */ ({ type: 'page', fields: [
      { name: 'story.title', type: 'string', title: 'Title', required: true },
      { name: 'story.draft', type: 'boolean', title: 'Draft' },
    ] }),
    values: { story: { title: 'A weekend by the coast' } },
  };
}

function fixture(snapshot = stageOne()) {
  const { docId, doc, schema, values } = snapshot;
  const { store, id } = saveCheckpoint(createCheckpointStore(), snapshot);
  const section = doc.sections[0];
  const blocks = section.blocks.map((block) => block.id === 'title'
    ? { ...block, heading: values.story.title } : block);
  const web = { checkpointId: id, parity: { surface: 'web', ok: true, issues: [] } };
  const project = (/** @type {'mail' | 'tui'} */ surface) => ({
    checkpointId: id,
    parity: auditSurfaceParity(section, surface, { blocks }, { schema }),
    accessibility: auditUniversalA11y({ ...values, blocks }, { schema, surface }),
  });
  return { docId, doc, schema, values, checkpointStore: store, checkpointId: id,
    reports: { web, email: project('mail'), tui: project('tui') } };
}

function gate(input) {
  return evaluatePublishGate(buildPublishChecklist(input));
}

function codes(input) {
  const result = gate(input);
  assert.equal(result.allowed, false);
  return result.blockers.map(({ code }) => code);
}

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.equal(Object.isFrozen(value), true);
  for (const child of Object.values(value)) assertFrozen(child);
}

test('allows a verified Stage 1 revision with passing Tier-1 evidence', () => {
  const input = fixture();
  const original = structuredClone(input);
  const checklist = buildPublishChecklist(input);
  assert.equal(checklist.checkpointId, input.checkpointId);
  assert.equal(checklist.ready, true);
  assert.deepEqual(checklist.checks.map(({ kind, surface }) => [kind, surface]), [
    ['checkpoint', null], ['binding', 'web'], ['accessibility', 'web'], ['parity', 'web'],
    ['parity', 'email'], ['accessibility', 'email'], ['parity', 'tui'], ['accessibility', 'tui'],
  ]);
  assert.deepEqual(evaluatePublishGate(checklist), { allowed: true, blockers: [] });
  assert.deepEqual(summarizeBlockers(checklist), []);
  assert.deepEqual(input, original);
  assert.equal(Object.isFrozen(input.doc.sections[0].blocks), false);
  assert.equal(Object.isFrozen(input.reports.email.parity.issues), false);
});

test('normalizes mail and keeps checklist order stable', () => {
  const input = fixture();
  const { web, email, tui } = input.reports;
  const reports = { tui, mail: { ...email, parity: { ...email.parity, surface: 'email' } }, web };
  const restored = JSON.parse(JSON.stringify(input.checkpointStore));
  assert.deepEqual(buildPublishChecklist({ ...input, reports, checkpointStore: restored }),
    buildPublishChecklist(input));
  assert.ok(codes({ ...input, reports: { ...input.reports, mail: email } }).includes('surface-alias'));
  assert.ok(codes({ ...input, reports: { ...input.reports, print: email } }).includes('report-data'));
});

test('blocks absent and tampered checkpoints', () => {
  const input = fixture();
  assert.ok(codes(undefined).includes('checkpoint-missing'));
  assert.ok(codes({ ...input, checkpointId: 'unknown' }).includes('checkpoint-stage'));
  const checkpointStore = JSON.parse(JSON.stringify(input.checkpointStore));
  checkpointStore.entries[0].snapshot.docId = 'forged';
  assert.ok(codes({ ...input, checkpointStore }).includes('checkpoint-invalid'));
});

test('fences Stage 1 provenance to the current source', () => {
  const input = fixture();
  const { store, id } = saveCheckpoint(input.checkpointStore, {
    stage: 2, base: input.checkpointId, overlays: { email: {
      decision: 'use-stage-2', candidate: { blocks: [] }, translation: { ok: true, violations: [] },
      comparison: { decision: 'use-stage-2' },
    } },
  });
  assert.ok(codes({ ...input, checkpointStore: store, checkpointId: id }).includes('checkpoint-stage'));
  assert.ok(codes({ ...input, docId: 'another-story' }).includes('checkpoint-stale'));
  assert.ok(codes({ ...input, values: { story: { title: 'Later title' } } }).includes('checkpoint-stale'));
  input.doc.sections[0].blocks.reverse();
  assert.ok(codes(input).includes('checkpoint-stale'));
  input.doc.sections[0].blocks.reverse();
  input.schema.fields[0].title = 'Headline';
  assert.ok(codes(input).includes('checkpoint-stale'));
});

test('checks required fields and intent references', () => {
  const input = fixture();
  input.values.story.title = null;
  assert.ok(codes(input).includes('field-required'));
  input.values.story.title = 'Still here';
  input.doc.sections[0].blocks[1] = { ...input.doc.sections[0].blocks[1],
    intent: { boundFieldRefs: ['story.draft'] } };
  assert.ok(codes(input).includes('binding-value-missing'));
  Object.assign(input.doc.sections[0].blocks[1], { intent: { boundFieldRefs: ['story.unknown'] } });
  assert.ok(codes(input).includes('field-ref'));
});

test('resolves nested bindings from doc.fields, including false and zero', () => {
  const snapshot = stageOne();
  snapshot.schema.fields.push({ name: 'views', type: 'number', title: 'Views' });
  Object.assign(snapshot.doc.sections[0].blocks[1], { blocks: [
    { id: 'draft', type: 'badge', binding: { field: 'story.draft', mode: 'value', fallback: 'Draft' } },
    { id: 'views', type: 'badge', binding: { field: 'views' } },
  ] });
  Object.assign(snapshot.values, { story: { ...snapshot.values.story, draft: false }, views: 0 });
  Object.assign(snapshot.doc, { fields: snapshot.values });
  const { values, ...input } = fixture(snapshot);
  assert.equal(gate(input).allowed, true);
  assert.ok(codes({ ...input, values: {} }).includes('source-data'));
  const explicit = structuredClone(values);
  delete explicit.story['draft'];
  delete explicit['views'];
  Object.assign(input.doc, { fields: explicit });
  const missing = gate(input).blockers.filter(({ code }) => code === 'binding-value-missing');
  assert.deepEqual(missing.map(({ path }) => path), ['values.story.draft', 'values.views']);
});

test('rejects detached and incompatible source bindings', () => {
  const input = fixture();
  const title = input.doc.sections[0].blocks[0];
  title.binding.field = 'story.missing';
  assert.ok(codes(input).includes('binding-field'));
  title.binding.field = 'story.draft';
  assert.ok(codes(input).includes('binding-type'));
});

test('audits canonical accessibility using live bindings in authored order', () => {
  const input = fixture();
  input.values.story.title = ' ';
  input.doc.sections[0].blocks[2].label = '';
  Object.assign(input.doc.sections[0].blocks[1], { type: 'heading', level: 3 });
  const blockers = codes(input);
  for (const code of ['empty-heading', 'unlabelled-control', 'skipped-heading-level'])
    assert.ok(blockers.includes(code));
  Object.assign(input.schema.fields[0], { name: 'blocks' });
  input.doc.sections[0].blocks[0].binding.field = 'blocks';
  Object.assign(input.values, { blocks: ' ' });
  assert.ok(codes(input).includes('empty-heading'));
});

test('blocks parity reading-order faults and projected accessibility faults', () => {
  const input = fixture();
  const section = input.doc.sections[0];
  const blocks = section.blocks.map((block) => block.id === 'title'
    ? { ...block, heading: input.values.story.title } : block);
  input.reports.email.parity = auditSurfaceParity(section, 'mail',
    { blocks: blocks.toReversed() }, { schema: input.schema });
  input.reports.tui.accessibility = auditUniversalA11y({ blocks: [{ id: 'media', type: 'image' }] },
    { surface: 'tui' });
  const checklist = buildPublishChecklist(input);
  const result = evaluatePublishGate(checklist);
  assert.equal(result.allowed, false);
  assert.ok(result.blockers.some(({ code, surface }) => code === 'reading-order' && surface === 'email'));
  assert.ok(result.blockers.some(({ code, surface }) => code === 'missing-alt' && surface === 'tui'));
  const summary = summarizeBlockers(checklist);
  assert.match(summary[0], /^email · target\.blocks/);
  assert.match(summary.at(-1), /^tui · reports\.tui\.accessibility\.media/);
  for (const value of [checklist, result, summary]) assertFrozen(value);
  const prior = structuredClone(result);
  input.reports.email.parity.issues[0].message = 'Changed after building';
  assert.deepEqual(evaluatePublishGate(checklist), prior);
});

test('blocks missing, stale, mislabeled and contradictory reports', () => {
  const input = fixture();
  const { web, email, tui } = input.reports;
  for (const surface of ['web', 'email', 'tui']) {
    const reports = { ...input.reports };
    delete reports[surface];
    assert.ok(codes({ ...input, reports }).includes('report-missing'));
  }
  assert.ok(codes({ ...input, reports: { web, tui, email: { ...email, checkpointId: 'old' } } })
    .includes('report-checkpoint'));
  /** @type {[object, string][]} */ const invalid = [
    [{ surface: 'tui', ok: true, issues: [] }, 'report-surface'],
    [{ surface: 'mail', ok: true }, 'report-issues'],
    [{ surface: 'mail', ok: 'true', issues: [] }, 'report-failed'],
    [{ surface: 'mail', ok: false, issues: [] }, 'report-failed'],
    [{ surface: 'mail', ok: true, issues: [{ code: 'reading-order', message: 'Fix reading order' }] }, 'reading-order'],
  ];
  for (const [parity, expected] of invalid) {
    assert.ok(codes({ ...input, reports: { web, tui, email: { ...email, parity } } }).includes(expected));
  }
  assert.ok(codes({ ...input, reports: { ...input.reports, email: { ...email, accessibility: null } } })
    .includes('report-missing'));
});

test('rejects getters and inherited evidence', () => {
  const input = fixture();
  let reads = 0;
  const getter = () => { reads++; return true; };
  const withGetter = (object, key) => Object.defineProperty(object, key, { get: getter });
  const { web, email, tui } = input.reports;
  const invalid = [
    withGetter({ ...input }, 'doc'),
    withGetter({ ...input }, 'checkpointStore'),
    withGetter({ ...input }, 'reports'),
    { ...input, values: Object.create(input.values) },
    { ...input, values: { story: withGetter({}, 'title') } },
    { ...input, reports: Object.assign(Object.create({ email }), { web, tui }) },
    { ...input, reports: { web, tui, email: { ...email, parity: Object.create(email.parity) } } },
    { ...input, reports: { web, tui, email: { ...email, parity: withGetter({ ...email.parity }, 'ok') } } },
    { ...input, reports: withGetter({ web, email, tui }, 'mail') },
  ];
  for (const item of invalid) assert.equal(gate(item).allowed, false);
  assert.ok(codes(invalid.at(-1)).includes('surface-alias'));
  assert.equal(reads, 0);
});

test('the gate rejects fabricated and cloned checklists', () => {
  const valid = buildPublishChecklist(fixture());
  const forgery = { get checks() { throw new Error('Unexpected access'); }, ready: true };
  for (const item of [forgery, structuredClone(valid), undefined])
    assert.equal(evaluatePublishGate(item).blockers[0].code, 'checklist-invalid');
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.equal(gate(proxy).allowed, false);
});
