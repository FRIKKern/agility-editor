import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planSurfaceBuild } from './surface-plan.js';

/** @typedef {import('./surface-plan.js').Options} Options */
/** @typedef {import('../model/binding.js').DocSchema} DocSchema */

const doc = {
  blocks: [
    { type: 'section', id: 'intro', blocks: [
      { type: 'heading', id: 'title', binding: { field: 'hero.title', mode: 'text' } },
      { type: 'paragraph', id: 'summary', binding: { field: 'hero.title', fallback: 'Preview' } },
      { type: 'image', id: 'art', intent: { boundFieldRefs: ['artwork'] } },
    ] },
    { type: 'action', id: 'next', label: 'Continue', href: '/next' },
  ],
};
/** @type {DocSchema} */
const schema = { type: 'page', fields: [
  { name: 'hero.title', type: 'string', title: 'Title', required: true },
  { name: 'artwork', type: 'image', title: 'Artwork' },
  { name: 'internal', type: 'boolean', title: 'Internal', required: true },
] };
const values = { hero: { title: 'Home' }, artwork: { src: '/art.png', alt: 'A triangle' }, internal: false };
const fields = [
  { blockId: 'title', field: 'hero.title' },
  { blockId: 'summary', field: 'hero.title' },
  { blockId: 'art', field: 'artwork' },
];
const parity = { ok: true, issues: [] };
const checkpoint = { fields, parity };
const accepted = { ok: true, violations: [] };
/** @type {Options} */
const clean = {
  schema, values,
  evidence: {
    mail: { checkpoint, taste: accepted, candidate: checkpoint },
    tui: { checkpoint },
  },
};

test('plans Tier-1 builds in stable dependency order and preserves each source field reference', () => {
  const plan = planSurfaceBuild(doc, clean);
  assert.equal(plan.ready, true);
  assert.deepEqual(plan.requiredFields, fields);
  assert.deepEqual(plan.builds.map(({ surface, artifact, requiredTransforms, ready, coverage }) =>
    [surface, artifact, requiredTransforms, ready, coverage.missing, coverage.unexpected]), [
    ['web', 'canonical', [], true, [], []],
    ['mail', 'candidate', ['web-to-mail'], true, [], []],
    ['tui', 'checkpoint', ['web-to-tui'], true, [], []],
  ]);
  assert.deepEqual(plan.diagnostics.map(({ code, severity, surface }) => [code, severity, surface]), [
    ['taste-pending', 'warning', 'tui'],
  ]);
  const steps = plan.builds.flatMap(({ steps }) => steps);
  assert.deepEqual(steps.map(({ id }) => id), [
    'web:validate', 'web:check-fields', 'web:render',
    'mail:transform', 'mail:taste', 'mail:render', 'mail:check-fields', 'mail:parity',
    'tui:transform', 'tui:taste', 'tui:render', 'tui:check-fields', 'tui:parity',
  ]);
  const seen = new Set();
  for (const { id, dependsOn } of steps) {
    assert.ok(!seen.has(id));
    for (const dependency of dependsOn) assert.ok(seen.has(dependency), `${id} depends on ${dependency}`);
    seen.add(id);
  }
  for (const { surface, steps } of plan.builds.slice(1)) {
    assert.deepEqual(steps.map(({ dependsOn }) => dependsOn), [
      ['web:check-fields'], [`${surface}:transform`], [`${surface}:taste`],
      [`${surface}:render`], ['web:render', `${surface}:check-fields`],
    ]);
  }
  const reversed = { ...checkpoint, fields: fields.toReversed() };
  const reordered = { ...clean.evidence, tui: { checkpoint: reversed } };
  assert.deepEqual(planSurfaceBuild(doc, {
    ...clean, surfaces: ['tui', 'mail', 'web', 'tui'], evidence: reordered,
  }), plan);
});

test('includes the canonical dependency for a translated build and scopes reports to requested surfaces', () => {
  const plan = planSurfaceBuild(doc, { ...clean, surfaces: ['tui'] });
  assert.deepEqual(plan.builds.map(({ surface }) => surface), ['web', 'tui']);
  assert.equal(plan.ready, true);
  const web = planSurfaceBuild({ blocks: [{ type: 'paragraph', id: 'body' }] }, { surfaces: ['web'] });
  assert.deepEqual(web.builds.map(({ surface }) => surface), ['web']);
  assert.deepEqual(web.diagnostics, []);
  assert.equal(web.ready, true);
});

test('plants missing, moved and additional field refs on the selected artifact', () => {
  const moved = { blockId: 'next', field: 'artwork' };
  const planted = { fields: [moved, fields[0]], parity };
  const plan = planSurfaceBuild(doc, {
    ...clean, evidence: { ...clean.evidence, mail: { checkpoint, taste: accepted, candidate: planted } },
  });
  assert.equal(plan.ready, false);
  assert.equal(plan.builds[1].ready, false);
  assert.equal(plan.builds[2].ready, true);
  assert.deepEqual(plan.builds[1].coverage, { missing: fields.slice(1), unexpected: [moved] });
  assert.deepEqual(plan.diagnostics.filter(({ surface }) => surface === 'mail').map(({ code, severity }) =>
    [code, severity]), [
    ['field-missing', 'blocking'], ['field-missing', 'blocking'], ['field-unexpected', 'blocking'],
  ]);
  assert.deepEqual(plan.diagnostics.filter(({ surface }) => surface === 'mail').map(({ message }) => message), [
    '“Home” needs coverage for hero.title',
    '“Image” needs coverage for artwork',
    '“Continue” introduces a reference to artwork',
  ]);
});

test('rejected Taste selects the checkpoint and uses that artifact’s coverage and Parity reports', () => {
  const rejected = { ok: false, violations: [{ code: 'copy', path: 'blocks', message: 'Copy changed' }] };
  const failed = { fields, parity: { ok: false } };
  const fallback = planSurfaceBuild(doc, {
    ...clean, surfaces: ['mail'], evidence: { mail: { taste: rejected, candidate: failed, checkpoint } },
  });
  assert.equal(fallback.ready, true);
  assert.equal(fallback.builds[1].artifact, 'checkpoint');
  assert.deepEqual(fallback.diagnostics.map(({ code, severity }) => [code, severity]), [
    ['taste-rejected', 'warning'],
  ]);

  const blocked = planSurfaceBuild(doc, {
    ...clean, surfaces: ['mail'], evidence: { mail: { taste: rejected, candidate: checkpoint, checkpoint: failed } },
  });
  assert.equal(blocked.ready, false);
  assert.deepEqual(blocked.diagnostics.map(({ code, severity }) => [code, severity]), [
    ['taste-rejected', 'warning'], ['parity-failed', 'blocking'],
  ]);
  assert.equal(blocked.diagnostics[1].path, 'evidence.mail.checkpoint.parity');
});

test('blocks pending Parity and missing coverage even with a passing Taste review', () => {
  const plan = planSurfaceBuild(doc, {
    ...clean, surfaces: ['mail'], evidence: { mail: { taste: accepted, checkpoint } },
  });
  assert.equal(plan.ready, false);
  assert.equal(plan.builds[1].artifact, 'candidate');
  assert.deepEqual(plan.diagnostics.map(({ code, severity }) => [code, severity]), [
    ['field-missing', 'blocking'], ['field-missing', 'blocking'], ['field-missing', 'blocking'],
    ['parity-pending', 'blocking'],
  ]);
  assert.equal(plan.diagnostics.at(-1).path, 'evidence.mail.candidate.parity');
});

test('blocks a passing Parity report copied from a different surface', () => {
  const copied = { ...checkpoint, parity: { ...parity, surface: 'tui' } };
  const plan = planSurfaceBuild(doc, {
    ...clean, surfaces: ['mail'], evidence: { mail: { checkpoint: copied } },
  });
  assert.equal(plan.ready, false);
  assert.deepEqual(plan.diagnostics.map(({ code, severity }) => [code, severity]), [
    ['taste-pending', 'warning'], ['parity-surface', 'blocking'],
  ]);
});

test('blocks a planted source binding fault and invalid or missing required Document Field values', () => {
  const planted = structuredClone(doc);
  planted.blocks[0].blocks[0].binding.field = 'hero.absent';
  const plan = planSurfaceBuild(planted, { ...clean, values: { hero: { title: 42 }, artwork: values.artwork } });
  assert.equal(plan.ready, false);
  assert.ok(plan.builds.every(({ ready }) => ready === false));
  const findings = plan.diagnostics.filter(({ surface }) => surface === 'web');
  assert.deepEqual(findings.map(({ code, path, severity }) => [code, path, severity]), [
    ['field-value', 'values.hero.title', 'blocking'],
    ['field-required', 'values.internal', 'blocking'],
    ['binding-field', 'doc.blocks[0].blocks[0].binding.field', 'blocking'],
  ]);
});

test('blocks empty, unknown and malformed build inputs', () => {
  assert.equal(planSurfaceBuild(doc, { ...clean, surfaces: [] }).diagnostics[0].code, 'surface-list');
  const unsupported = planSurfaceBuild(doc, { ...clean, surfaces: ['web', 'pdf'] });
  assert.equal(unsupported.ready, false);
  assert.deepEqual(unsupported.builds.map(({ surface }) => surface), ['web']);
  assert.equal(unsupported.diagnostics[0].code, 'surface-unsupported');
  const empty = planSurfaceBuild({ blocks: [] }, { surfaces: ['web'] });
  assert.equal(empty.ready, false);
  assert.equal(empty.diagnostics[0].code, 'empty-web');
  const duplicate = planSurfaceBuild({ blocks: [doc.blocks[1], doc.blocks[1]] }, { surfaces: ['web'] });
  assert.equal(duplicate.ready, false);
  assert.equal(duplicate.diagnostics[0].code, 'block-identity');
});

test('leaves the source and evidence intact and takes fresh snapshots for each plan', () => {
  const source = structuredClone(doc);
  const options = structuredClone(clean);
  const first = planSurfaceBuild(source, options);
  assert.deepEqual(source, doc);
  assert.deepEqual(options, clean);
  first.requiredFields[0].field = 'changed';
  first.builds[1].steps[0].dependsOn.length = 0;
  assert.deepEqual(planSurfaceBuild(source, options), planSurfaceBuild(doc, clean));
});
