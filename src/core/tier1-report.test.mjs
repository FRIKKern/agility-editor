import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeMailCompatibility, GMAIL_CLIP_LIMIT_BYTES } from '../ops/mail-compat.js';
import { auditUniversalA11y } from './a11y-audit.js';
import { reportDocStats } from './doc-stats.js';
import { auditSurfaceParity } from './surface-parity.js';
import { evaluateTasteComparison } from './taste-compare.js';
import { evaluateTasteTranslation } from './taste-translate.js';
import { buildTier1ReadinessReport, formatTier1Summary } from './tier1-report.js';
import { planTuiFlow } from './tui-flow.js';

const revision = 'draft-7';
/** @type {import('../model/binding.js').DocSchema} */
const schema = { type: 'guide', fields: [{ name: 'title', type: 'string', title: 'Title' }] };

/** @returns {import('../ops/tui-transform.js').WebSection} */
function guide() {
  return {
    id: 'guide', type: 'section', title: 'Trail guide', blocks: [
      { id: 'title', type: 'heading', level: 1, heading: 'Trail guide', binding: { field: 'title' } },
      { id: 'route', type: 'link', text: 'Find the trail', href: '/trail' },
    ],
    layout: {
      mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' }, relations: [],
      frames: { wide: { cols: 24, ref: true, places: { title: { area: [1, 1, 2, 25] },
        route: { area: [2, 1, 3, 25] } } } },
    },
  };
}

// A saved compatibility verdict. The client analyzer owns the HTML and token rules.
/** @type {ReturnType<typeof analyzeMailCompatibility>} */
const compatibility = { ok: true, findings: [], gmail: {
  bytes: 512, limitBytes: GMAIL_CLIP_LIMIT_BYTES, remainingBytes: GMAIL_CLIP_LIMIT_BYTES - 512, clipped: false,
} };

function fixture() {
  const web = guide();
  const stats = reportDocStats(web, { doc: web, schema });
  return { revision, surfaces: {
    web: { stage1: { revision, stats, a11y: auditUniversalA11y(web, { schema }) } },
    email: { stage1: {
      revision, a11y: auditUniversalA11y(web, { schema, surface: 'mail' }),
      parity: auditSurfaceParity(web, 'mail', web, { schema }), compatibility,
    } },
    tui: { stage1: {
      revision, a11y: auditUniversalA11y(web, { schema, surface: 'tui' }),
      parity: auditSurfaceParity(web, 'tui', web, { schema }), flow: planTuiFlow(web),
    } },
  } };
}

function approved() {
  const { revision, surfaces } = fixture();
  const web = { ...guide(), schema };
  const candidate = { ...web, adaptations: [] };
  const snapshot = { width: 16, height: 24, blocks: [
    { id: 'title', box: { x: 0, y: 0, w: 16, h: 4, content_w: 16, content_h: 4 } },
    { id: 'route', box: { x: 0, y: 8, w: 10, h: 2, content_w: 10, content_h: 2 } },
  ] };
  const kin = { compact: snapshot, sheet: snapshot, wide: snapshot };
  const { decision } = evaluateTasteComparison(kin, kin);
  return { revision, surfaces: { ...surfaces,
    email: { ...surfaces.email, stage2: { ...structuredClone(surfaces.email.stage1), decision,
      translation: evaluateTasteTranslation(web, candidate, 'mail') } },
    tui: { ...surfaces.tui, stage2: { ...structuredClone(surfaces.tui.stage1), decision,
      translation: evaluateTasteTranslation(web, candidate, 'tui') } },
  } };
}

/** @param {unknown} value */
function freeze(value) {
  if (value === null || typeof value !== 'object') return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}

test('current guardrails and approved taste overlays are ready without changing evidence', () => {
  const input = approved();
  const before = structuredClone(input);
  freeze(input);
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, true);
  assert.deepEqual(report.stage1, { ready: true });
  assert.deepEqual(report.stage2, { status: 'approved', fallbackSurfaces: [] });
  assert.deepEqual(report.blockers, []);
  assert.deepEqual(report.warnings, []);
  assert.equal(report.revision, revision);
  assert.deepEqual(Object.values(report.surfaces).map(({ selectedStage }) => selectedStage),
    ['stage1', 'stage2', 'stage2']);
  assert.deepEqual(report.surfaces.web.metrics.fields, { declared: 1, bound: 1, boundBlocks: 1, coverageRatio: 1 });
  assert.equal(report.surfaces.email.stage2.evidence.metrics.parity.preservedFields, 1);
  assert.deepEqual(report.surfaces.email.stage1.metrics.gmail, compatibility.gmail);
  assert.deepEqual(report.surfaces.tui.stage1.metrics.tui.viewport, { cols: 80, rows: 24 });
  assert.deepEqual(input, before);
  assert.deepEqual(buildTier1ReadinessReport(input), report);
});

for (const [decision, status] of /** @type {const} */ ([
  ['rollback-to-stage-1', 'rejected'], ['refine-stage-2', 'pending'], [undefined, 'pending'],
])) {
  test(`a ${decision ?? 'missing'} taste decision uses the verified checkpoint`, () => {
    const { revision, surfaces } = fixture();
    const input = { revision, surfaces: { ...surfaces, email: { ...surfaces.email, stage2: { decision } },
      tui: { ...surfaces.tui, stage2: { decision } } } };
    const report = buildTier1ReadinessReport(input);
    assert.equal(report.ready, true);
    assert.deepEqual(report.stage2, { status, fallbackSurfaces: ['email', 'tui'] });
    assert.deepEqual(report.blockers, []);
    assert.equal(report.surfaces.email.stage2.evidence, null);
    assert.equal(report.surfaces.tui.selectedStage, 'stage1');
    assert.equal(report.warnings.length, status === 'rejected' ? 2 : 0);
  });
}

test('old, untagged, and absent Stage 1 evidence each block the release', () => {
  const { revision, surfaces } = approved();
  surfaces.web.stage1.revision = 'draft-6';
  delete surfaces.email.stage1.revision;
  delete surfaces.tui.stage1;
  const report = buildTier1ReadinessReport({ revision, surfaces });
  assert.equal(report.ready, false);
  assert.equal(report.stage1.ready, false);
  assert.deepEqual(report.blockers.map(({ surface, stage, code }) => [surface, stage, code]), [
    ['web', 'stage1', 'stale-revision'], ['email', 'stage1', 'missing-revision'], ['tui', 'stage1', 'missing-evidence'],
  ]);
  assert.equal(report.surfaces.web.metrics, null);
  assert.deepEqual(Object.values(report.surfaces).map(({ selectedStage }) => selectedStage), [null, null, null]);
});

test('an approved overlay needs its own current reports', () => {
  const input = approved();
  input.surfaces.email.stage2.revision = 'draft-6';
  delete input.surfaces.tui.stage2.translation;
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, false);
  assert.equal(report.stage1.ready, true);
  assert.equal(report.stage2.status, 'blocked');
  assert.deepEqual(report.blockers.map(({ surface, stage, check, code }) => [surface, stage, check, code]), [
    ['email', 'stage2', 'revision', 'stale-revision'], ['tui', 'stage2', 'taste', 'missing-report'],
  ]);
});

test('the mail alias produces the same scorecard and conflicting aliases block', () => {
  const { revision, surfaces: { web, email, tui } } = approved();
  const canonical = buildTier1ReadinessReport({ revision, surfaces: { web, email, tui } });
  assert.deepEqual(buildTier1ReadinessReport({ revision, surfaces: { tui, mail: email, web } }), canonical);
  assert.deepEqual(Object.keys(canonical.surfaces), ['web', 'email', 'tui']);
  const duplicate = buildTier1ReadinessReport({ revision, surfaces: { web, email, mail: email, tui } });
  assert.equal(duplicate.ready, false);
  assert.equal(duplicate.surfaces.email.ready, false);
  assert.equal(duplicate.blockers[0].code, 'duplicate-email');
});

test('structural, accessibility, compatibility and terminal findings block in stable order', () => {
  const input = fixture();
  const { email, tui } = input.surfaces;
  const web = guide();
  const dropped = { ...web, blocks: web.blocks.slice(1) };
  email.stage1.parity = auditSurfaceParity(web, 'mail', dropped, { schema });
  email.stage1.compatibility = analyzeMailCompatibility('<p>Trail details</p>');
  const inaccessible = guide();
  inaccessible.blocks[1].keyboardReachable = false;
  tui.stage1.a11y = auditUniversalA11y(inaccessible, { schema, surface: 'tui' });
  tui.stage1.flow.focusLinks.route.next = 'title';
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, false);
  assert.equal(report.surfaces.web.ready, true);
  assert.deepEqual(report.blockers.map(({ surface, check, code }) => [surface, check, code]), [
    ['email', 'parity', 'missing-block'], ['email', 'parity', 'binding-missing'],
    ['email', 'compatibility', 'outlook-mso-wrap'], ['email', 'compatibility', 'apple-mail-dark-tokens'],
    ['email', 'compatibility', 'mail-safe-stack'], ['tui', 'a11y', 'keyboard-unreachable'],
    ['tui', 'tui-flow', 'focus-trap'],
  ]);
  assert.equal(report.surfaces.email.stage1.metrics.parity.preservedFields, 0);
  assert.equal(report.blockers[2].client, 'outlook');
  assert.equal(report.blockers[5].blockId, 'route');
});

test('incomplete proof and an audit for another surface block even with the current revision', () => {
  const input = fixture();
  delete input.surfaces.web.stage1.stats;
  input.surfaces.email.stage1.a11y = input.surfaces.web.stage1.a11y;
  delete input.surfaces.tui.stage1.flow;
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, false);
  assert.deepEqual(report.blockers.map(({ surface, check, code }) => [surface, check, code]), [
    ['web', 'stats', 'missing-report'], ['email', 'a11y', 'wrong-surface'], ['tui', 'tui-flow', 'missing-report'],
  ]);
  assert.equal(buildTier1ReadinessReport().blockers[0].code, 'missing-release-revision');
});

test('document estimates and unused fields are visible without blocking valid surface audits', () => {
  const input = fixture();
  const web = guide();
  const fields = [...schema.fields, { name: 'aside', type: /** @type {const} */ ('string'), title: 'Aside' }];
  const stats = reportDocStats(web, { doc: web, schema: { ...schema, fields },
    budgets: { webWords: 1, mailHtmlBytes: 1, tuiRows: 1 } });
  input.surfaces.web.stage1.stats = stats;
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, true);
  assert.deepEqual(report.surfaces.web.metrics, stats.web);
  assert.deepEqual(report.surfaces.email.metrics, stats.mail);
  assert.deepEqual(report.surfaces.tui.metrics, stats.tui);
  assert.deepEqual(report.warnings.map(({ surface, code, path }) => [surface, code, path]), [
    ['web', 'unused-fields', undefined], ['web', 'over-budget', 'words'],
    ['email', 'over-budget', 'estimatedHtmlBytes'], ['tui', 'over-budget', 'estimatedRows'],
  ]);
});

test('a supplied visual approval cannot override a translation violation', () => {
  const input = approved();
  const web = guide();
  input.surfaces.email.stage2.translation = evaluateTasteTranslation(web, {
    blocks: web.blocks.slice(1), adaptations: [],
  }, 'mail', { sourceSchema: schema });
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.ready, false);
  assert.equal(report.stage1.ready, true);
  assert.equal(report.surfaces.email.selectedStage, null);
  assert.ok(report.blockers.some(({ code, stage }) => code === 'block-lost' && stage === 'stage2'));
});

test('the CLI summary names the release, stages, surfaces, and remediation in plain text', () => {
  const input = fixture();
  input.revision = 'draft-7\u001b\nnext';
  for (const { stage1 } of Object.values(input.surfaces)) stage1.revision = input.revision;
  input.surfaces.email.stage1.compatibility = analyzeMailCompatibility(undefined);
  const report = buildTier1ReadinessReport(input);
  assert.equal(report.summaryText, formatTier1Summary(report));
  assert.deepEqual(report.summaryText.split('\n'), [
    'Tier 1 BLOCKED (revision draft-7 next)',
    'Stage 1 Safe Checkpoint - blocked',
    'Stage 2 Visual Taste - pending (Stage 1 fallback for TUI)',
    'Web - Stage 1',
    'Email - blocked (taste pending)',
    'TUI - Stage 1 (taste pending)',
    'Blocker [Email, Stage 1, all, html] mail-html - Expected Tier-1 email HTML',
  ]);
});
