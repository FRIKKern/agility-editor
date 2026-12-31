import assert from 'node:assert/strict';
import test from 'node:test';
import { assemblePublishProof } from './publish-proof.js';

const docId = 'event-guide';
const rev = 'rev-7';
const surfaces = ['web', 'email', 'tui'];
const verdict = (surface) => ({ docId, rev, surface, status: 'pass', laws: [{ id: 'ORDER-1', status: 'pass' }] });
const approval = (surface) => ({
  docId, rev, surface, status: 'approved',
  capture: { id: 'comparison-7', viewports: [360, 720] },
  audit: { captureId: 'comparison-7', ok: true, issues: [] },
});

function fixture() {
  return {
    docId, rev,
    doc: { id: docId, _rev: rev, fields: { article: { heading: 'Entry guide', visible: false } } },
    schema: { type: 'page', fields: [
      { name: 'article.heading', type: 'text', title: 'Heading', constraints: { maxLength: 40, minLength: 1 } },
      { name: 'article.visible', type: 'boolean', title: 'Visible', default: false },
    ] },
    stage1: { web: verdict('web'), email: verdict('email'), tui: verdict('tui') },
    stage2: undefined,
  };
}

function blocked(input, path, code) {
  const result = assemblePublishProof(input);
  assert.equal(result.eligible, false);
  assert.equal(result.stage, null);
  assert.equal(result.canonicalPayload, null);
  assert.ok(result.blockers.some((issue) => issue.path === path && (!code || issue.code === code)), path);
  return result;
}

function assertFrozen(value) {
  if (value === null || typeof value !== 'object') return;
  assert.ok(Object.isFrozen(value));
  Object.values(value).forEach(assertFrozen);
}

test('assembles the current Tier-1 checkpoints with the document fields and ordered schema', () => {
  const input = fixture();
  const result = assemblePublishProof(input);
  assert.equal(result.eligible, true);
  assert.equal(result.stage, 1);
  assert.equal(result.rev, rev);
  assert.deepEqual(result.blockers, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(Object.keys(result.surfaces), surfaces);
  for (const surface of surfaces) {
    assert.deepEqual(result.surfaces[surface], { checkpoint: input.stage1[surface], overlay: null });
  }
  assert.deepEqual(JSON.parse(result.canonicalPayload), {
    version: 1, docId, rev, stage: 1, doc: { fields: input.doc.fields }, schema: input.schema,
    surfaces: result.surfaces,
  });
});

test('normalizes Mail in both evidence maps and nested surface tags', () => {
  const input = fixture();
  const approved = approval('email');
  const email = { ...approved, capture: { ...approved.capture, surface: 'email' } };
  const primary = assemblePublishProof({ ...input, stage2: { email } });
  const mail = { ...email, surface: 'mail', capture: { ...email.capture, surface: 'mail' } };
  const variant = { ...input, stage1: { web: input.stage1.web, mail: verdict('mail'), tui: input.stage1.tui },
    stage2: { mail } };
  const aliased = assemblePublishProof(variant);
  assert.equal(aliased.eligible, true);
  assert.equal(aliased.stage, 2);
  assert.deepEqual(Object.keys(aliased.surfaces), surfaces);
  assert.equal(aliased.surfaces.email.checkpoint.surface, 'email');
  assert.deepEqual(aliased.surfaces.email.overlay, email);
  assert.equal(aliased.canonicalPayload, primary.canonicalPayload);
  assert.equal(mail.surface, 'mail');
  assert.equal(mail.capture.surface, 'mail');
});

test('refuses ambiguous Email entries and cross-surface evidence', () => {
  const input = fixture();
  blocked({ ...input, stage1: { ...input.stage1, mail: { ...verdict('mail'), rev: 'older' } } },
    'stage1.email', 'proof-surface');
  blocked({ ...input, stage2: { email: approval('email'), mail: { status: 'pending' } } },
    'stage2.email', 'proof-surface');
  input.stage1.email.surface = 'tui';
  blocked(input, 'stage1.email.surface', 'proof-surface');
});

test('requires a current passing verdict on every Tier-1 surface', () => {
  for (const surface of surfaces) {
    const input = fixture();
    const entry = input.stage1[surface];
    delete input.stage1[surface];
    blocked(input, `stage1.${surface}`, 'proof-data');
    input.stage1[surface] = { ...entry, status: 'fail' };
    blocked(input, `stage1.${surface}.status`, 'checkpoint-failed');
    input.stage1[surface] = { ...entry, status: true };
    blocked(input, `stage1.${surface}.status`, 'checkpoint-failed');
    for (const key of ['docId', 'rev']) {
      input.stage1[surface] = { ...entry, [key]: 'other' };
      blocked(input, `stage1.${surface}.${key}`, 'proof-scope');
      delete input.stage1[surface][key];
      blocked(input, `stage1.${surface}.${key}`, 'proof-scope');
    }
  }
});

test('requires the requested document and revision and checks the draft identity when supplied', () => {
  const input = fixture();
  blocked({ ...input, docId: undefined }, 'docId', 'proof-scope');
  for (const missing of [undefined, null, '', ' ', false, Infinity, 0.5]) {
    blocked({ ...input, rev: missing }, 'rev', 'proof-scope');
  }
  blocked({ ...input, doc: { ...input.doc, id: 'other' } }, 'doc.id', 'proof-scope');
  blocked({ ...input, doc: { ...input.doc, _rev: 'older' } }, 'doc._rev', 'proof-scope');
  const inputWithInteger = { ...input, rev: 0, doc: { ...input.doc, _rev: 0 } };
  for (const surface of surfaces) inputWithInteger.stage1[surface].rev = 0;
  assert.equal(assemblePublishProof(inputWithInteger).rev, 0);
  assert.equal(assemblePublishProof(inputWithInteger).eligible, true);
  inputWithInteger.stage1.web.rev = '0';
  blocked(inputWithInteger, 'stage1.web.rev', 'proof-scope');
});

test('uses the same Stage 1 payload while Taste is pending or rejected', () => {
  const input = fixture();
  const checkpoint = assemblePublishProof(input);
  for (const status of ['pending', 'rejected']) {
    const overlay = { status, docId: 'other', rev: 'older', capture: undefined };
    const stage2 = { email: overlay };
    const result = assemblePublishProof({ ...input, stage2 });
    assert.equal(result.eligible, true);
    assert.equal(result.stage, 1);
    assert.equal(result.canonicalPayload, checkpoint.canonicalPayload);
    assert.deepEqual(result.warnings.map(({ code, path }) => [code, path]), [[`taste-${status}`, 'stage2.email']]);
  }
});

test('retains all checkpoints when a current approved overlay is selected', () => {
  const input = fixture();
  const stage2 = { tui: approval('tui'), email: { status: 'pending' } };
  const result = assemblePublishProof({ ...input, stage2 });
  assert.equal(result.eligible, true);
  assert.equal(result.stage, 2);
  assert.deepEqual(result.surfaces.tui.overlay, stage2.tui);
  assert.equal(result.surfaces.email.overlay, null);
  for (const surface of surfaces) assert.deepEqual(result.surfaces[surface].checkpoint, input.stage1[surface]);
  assert.deepEqual(JSON.parse(result.canonicalPayload).surfaces, result.surfaces);
  input.stage1.tui.status = 'fail';
  blocked({ ...input, stage2 }, 'stage1.tui.status', 'checkpoint-failed');
});

test('blocks approved overlays with a missing or stale scope', () => {
  const input = fixture();
  for (const key of ['docId', 'rev']) {
    const email = { ...approval('email'), [key]: 'older' };
    blocked({ ...input, stage2: { email } }, `stage2.email.${key}`, 'proof-scope');
    delete email[key];
    blocked({ ...input, stage2: { email } }, `stage2.email.${key}`, 'proof-scope');
  }
});

test('blocks approved overlays with absent, invalid or mismatched capture and audit evidence', () => {
  const input = fixture();
  const email = approval('email');
  for (const slot of ['capture', 'audit']) {
    const altered = { ...email };
    delete altered[slot];
    blocked({ ...input, stage2: { email: altered } }, `stage2.email.${slot}`, `taste-${slot}`);
    altered[slot] = {};
    blocked({ ...input, stage2: { email: altered } }, `stage2.email.${slot}`, `taste-${slot}`);
    altered[slot] = { ...email[slot], rev: 'older' };
    blocked({ ...input, stage2: { email: altered } }, `stage2.email.${slot}.rev`, 'proof-scope');
  }
  for (const patch of [{ captureId: 'other' }, { ok: false }, { issues: ['finding'] }]) {
    const stage2 = { email: { ...email, audit: { ...email.audit, ...patch } } };
    blocked({ ...input, stage2 }, 'stage2.email.audit', 'taste-audit');
  }
});

test('rejects malformed Stage 2 maps and review statuses', () => {
  const input = fixture();
  blocked({ ...input, stage2: [] }, 'stage2', 'proof-surfaces');
  blocked({ ...input, stage2: { terminal: approval('tui') } }, 'stage2', 'proof-surface');
  blocked({ ...input, stage2: { tui: { status: 'unexpected' } } }, 'stage2.tui.status', 'taste-status');
});

test('checks document field data and validates the schema using the field rules', () => {
  const input = fixture();
  for (const fields of [undefined, null, []]) {
    blocked({ ...input, doc: { ...input.doc, fields } }, 'doc.fields', 'proof-data');
  }
  const empty = { ...input, doc: { fields: {} }, schema: { type: 'page', fields: [] } };
  assert.equal(assemblePublishProof(empty).eligible, true);
  blocked({ ...input, schema: undefined }, 'schema', 'proof-data');
  input.schema.fields[0].constraints.maxLength = -1;
  blocked(input, 'schema.fields[0].constraints', 'field-constraints');
});

test('refuses cyclic or accessor-backed evidence without invoking getters', () => {
  const input = fixture();
  let reads = 0;
  const get = () => { reads++; return 'pass'; };
  Object.defineProperty(input.stage1.web, 'status', { enumerable: true, get });
  blocked(input, 'stage1.web', 'proof-data');
  assert.equal(reads, 0);
  input.stage1.web = verdict('web');
  const circular = {};
  circular['self'] = circular;
  blocked({ ...input, doc: { ...input.doc, fields: circular } }, 'doc.fields.self', 'proof-data');
  Object.defineProperty(input, 'stage2', { enumerable: true, get });
  blocked(input, 'stage2', 'proof-surfaces');
  assert.equal(reads, 0);
});

test('returns deeply frozen, detached results without changing or freezing inputs', () => {
  const input = { ...fixture(), stage2: { web: approval('web'), email: { status: 'rejected' } } };
  const before = structuredClone(input);
  const result = assemblePublishProof(input);
  assert.deepEqual(input, before);
  assertFrozen(result);
  assertFrozen(blocked({ ...input, rev: 'newer' }, 'stage1.web.rev'));
  input.doc.fields.article.heading = 'Later edit';
  input.schema.fields[0].constraints.maxLength = 99;
  input.stage1.web.laws[0].id = 'Edited-law';
  input.stage2.web.capture.viewports.push(1200);
  const payload = JSON.parse(result.canonicalPayload);
  assert.deepEqual(payload.doc.fields, before.doc.fields);
  assert.deepEqual(payload.schema, before.schema);
  assert.deepEqual(result.surfaces.web.checkpoint.laws, before.stage1.web.laws);
  assert.deepEqual(result.surfaces.web.overlay.capture, before.stage2.web.capture);
});

test('keeps canonical bytes stable for reordered keys and changes them for ordered field edits', () => {
  const input = { ...fixture(), stage2: { tui: approval('tui') } };
  const result = assemblePublishProof(input);
  function reorder(value) {
    if (Array.isArray(value)) return value.map(reorder);
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)]));
    }
    return value;
  }
  assert.equal(assemblePublishProof(reorder(input)).canonicalPayload, result.canonicalPayload);
  input.schema.fields.reverse();
  assert.notEqual(assemblePublishProof(input).canonicalPayload, result.canonicalPayload);
});
