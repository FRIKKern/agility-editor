import { auditTuiFocus } from './tui-flow.js';

/** @typedef {import('./shell-profile.js').PreviewTarget} Surface */
/** @typedef {ReturnType<typeof import('./a11y-audit.js').auditUniversalA11y>} A11y */
/** @typedef {ReturnType<typeof import('./surface-parity.js').auditSurfaceParity>} Parity */
/** @typedef {ReturnType<typeof import('../ops/mail-compat.js').analyzeMailCompatibility>} Compatibility */
/** @typedef {ReturnType<typeof import('./tui-flow.js').planTuiFlow>} TuiFlow */
/** @typedef {ReturnType<typeof import('./doc-stats.js').reportDocStats>} Stats */
/** @typedef {ReturnType<typeof import('./taste-translate.js').evaluateTasteTranslation>} Translation */
/** @typedef {ReturnType<typeof import('./taste-compare.js').evaluateTasteComparison>['decision']} Decision */
/** @typedef {import('../model/types.js').Finding} Finding */
/** @typedef {{ revision?: string, a11y?: A11y, parity?: Parity, compatibility?: Compatibility, flow?: TuiFlow,
 *   stats?: Stats, translation?: Translation }} Evidence */
/** @typedef {{ stage1?: Evidence, stage2?: Evidence & { decision?: Decision } }} Projection */
/** @typedef {{ revision?: string, surfaces?: {
 *   web?: Pick<Projection, 'stage1'>, email?: Projection, mail?: Projection, tui?: Projection
 * } }} Input */
/** @typedef {'stage1' | 'stage2'} Stage */
/** @typedef {Omit<Finding, 'path'> & { path?: string, blockId?: string | null, client?: string }} Detail */
/** @typedef {Detail & { surface: Surface | null, stage: Stage, check: string }} Issue */

const TITLES = { web: 'Web', email: 'Email', tui: 'TUI' };
const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);

/** @param {unknown} surface */
const surfaceId = (surface) => surface === 'mail' ? 'email' : surface;

/** @param {unknown} value */
const revisionId = (value) => typeof value === 'string' && value.trim() ? value : null;

/** @param {Surface} surface @param {Stage} stage @param {string | null} revision
 * @param {Evidence | undefined} evidence @param {Issue[]} blockers
 */
function inspect(surface, stage, revision, evidence, blockers) {
  const supplied = revisionId(evidence?.revision);
  /** @type {Record<string, boolean>} */
  const checks = {};
  const mark = (check, code, message) => blockers.push({ surface, stage, check, code, message });
  const start = blockers.length;
  const view = { revision: supplied, ready: false, checks, metrics: {
    parity: /** @type {Parity['metrics'] | null} */ (null),
    gmail: /** @type {Compatibility['gmail']} */ (null),
    tui: /** @type {Pick<TuiFlow, 'viewport' | 'contentRows'> | null} */ (null),
  } };
  if (!evidence) {
    mark('revision', 'missing-evidence', 'Collect surface evidence for the current revision.');
    return view;
  }
  if (!revision || supplied !== revision) {
    mark('revision', supplied ? 'stale-revision' : 'missing-revision',
      'Regenerate this surface report for the current revision.');
    return view;
  }
  checks.revision = true;

  /** @param {string} check @param {string} label @param {boolean} ok @param {Detail[] | undefined} findings */
  function audit(check, label, ok, findings) {
    if (!Array.isArray(findings)) {
      mark(check, 'missing-report', `Provide the ${label} report for this surface.`);
    } else if (!findings.length && !ok) {
      mark(check, 'failed-report', `Rerun the ${label} check and include its findings.`);
    } else {
      for (const finding of findings) blockers.push({ ...finding, surface, stage, check });
    }
    checks[check] = ok && Array.isArray(findings) && findings.length === 0;
  }

  const { a11y, parity, compatibility, flow, translation, stats } = evidence;
  if (a11y && surfaceId(a11y.surface) !== surface) {
    mark('a11y', 'wrong-surface', 'Supply an accessibility audit for this surface.');
    checks.a11y = false;
  } else audit('a11y', 'accessibility audit', a11y?.ok === true, a11y?.issues);

  if (surface !== 'web') {
    if (parity && surfaceId(parity.surface) !== surface) {
      mark('parity', 'wrong-surface', 'Compare this projection with the current Web source.');
      checks.parity = false;
    } else {
      audit('parity', 'structural parity audit', parity?.ok === true && Boolean(parity.metrics), parity?.issues);
      if (parity?.metrics) view.metrics.parity = { ...parity.metrics };
    }
    if (stage === 'stage2') audit('taste', 'taste translation', translation?.ok === true, translation?.violations);
  }

  if (surface === 'email') {
    audit('compatibility', 'Email client compatibility', compatibility?.ok === true && compatibility.gmail != null,
      compatibility?.findings);
    if (compatibility?.gmail) view.metrics.gmail = { ...compatibility.gmail };
  }
  if (surface === 'tui') {
    if (Array.isArray(flow?.focusOrder) && flow.focusOrder.length > 0 && Array.isArray(flow.findings)
      && flow.viewport) {
      const findings = [...flow.findings, ...auditTuiFocus(flow)];
      audit('tui-flow', 'TUI flow', findings.length === 0, findings);
      view.metrics.tui = { viewport: { ...flow.viewport }, contentRows: flow.contentRows };
    } else audit('tui-flow', 'TUI reading and focus flow', false, undefined);
  }
  if (surface === 'web') {
    checks.stats = stats?.web?.blocks > 0 && Boolean(stats.web.fields && stats.mail && stats.tui)
      && Array.isArray(stats.overBudget);
    if (!checks.stats) mark('stats', 'missing-report', 'Measure document and field health for the Web source.');
  }
  view.ready = blockers.length === start;
  return view;
}

/** @param {Surface} surface @param {Projection | undefined} input @param {string | null} revision
 * @param {Issue[]} blockers @param {Issue[]} warnings
 */
function score(surface, input, revision, blockers, warnings) {
  const stage1 = inspect(surface, 'stage1', revision, input?.stage1, blockers);
  const decision = surface === 'web' ? undefined : input?.stage2?.decision;
  const overlay = decision === 'use-stage-2' ? inspect(surface, 'stage2', revision, input.stage2, blockers) : null;
  const status = surface === 'web' ? 'source' : overlay ? (overlay.ready ? 'approved' : 'blocked')
    : decision === 'rollback-to-stage-1' ? 'rejected' : 'pending';
  const ready = stage1.ready && status !== 'blocked';
  const selectedStage = ready ? (status === 'approved' ? 'stage2' : 'stage1') : null;
  if (selectedStage === 'stage1' && status === 'rejected') {
    warnings.push({ surface, stage: 'stage2', check: 'taste', code: 'taste-rejected',
      message: 'Use the Safe Checkpoint or revise the overlay and review it again.' });
  }
  return { ready, selectedStage, stage1, stage2: { status, decision: decision ?? null, evidence: overlay } };
}

/** @param {Stats} stats @param {Issue[]} warnings */
function documentWarnings(stats, warnings) {
  const { declared, bound } = stats.web.fields;
  if (declared > bound) warnings.push({ surface: 'web', stage: 'stage1', check: 'stats', code: 'unused-fields',
    message: `${declared - bound} declared fields lack a valid binding. Review the unused declarations.` });
  for (const { surface, metric, actual, limit } of stats.overBudget) {
    warnings.push({ surface: surface === 'mail' ? 'email' : surface, stage: 'stage1', check: 'stats',
      code: 'over-budget', path: metric, message: `Reduce estimated ${metric} from ${actual} to ${limit} or less.` });
  }
}

/**
 * Aggregate revision-tagged audit results. Web Stage 1 is the authored source, including the document stats.
 * Compare each Email/TUI projection to that source. Supply a TUI flow plan with the routes used by the host.
 * Approval requires a visual comparison decision and current audits for that same overlay. A refinement,
 * rollback, or absent decision can release its verified Stage 1 checkpoint. Supply Email under one alias.
 * @param {Input} [input]
 */
export function buildTier1ReadinessReport(input) {
  const revision = revisionId(input?.revision);
  /** @type {Issue[]} */
  const blockers = [];
  /** @type {Issue[]} */
  const warnings = [];
  const reports = input?.surfaces;
  if (!revision) blockers.push({ surface: null, stage: 'stage1', check: 'revision',
    code: 'missing-release-revision', message: 'Supply the current source revision.' });
  const duplicateEmail = reports?.email != null && reports?.mail != null;
  if (duplicateEmail) blockers.push({ surface: 'email', stage: 'stage1', check: 'revision',
    code: 'duplicate-email', message: 'Provide a single Email report under email or mail.' });

  const stats = reports?.web?.stage1?.stats;
  const web = score('web', reports?.web, revision, blockers, warnings);
  const email = score('email', duplicateEmail ? undefined : reports?.email ?? reports?.mail,
    revision, blockers, warnings);
  const tui = score('tui', reports?.tui, revision, blockers, warnings);
  const doc = web.stage1.checks.stats ? stats : null;
  if (doc) documentWarnings(doc, warnings);
  const surfaces = {
    web: { ...web, metrics: doc ? { ...doc.web, fields: { ...doc.web.fields } } : null },
    email: { ...email, metrics: doc ? { ...doc.mail } : null },
    tui: { ...tui, metrics: doc ? { ...doc.tui } : null },
  };
  const stage1 = { ready: SURFACES.every((surface) => surfaces[surface].stage1.ready) };
  const emailStatus = email.stage2.status;
  const tuiStatus = tui.stage2.status;
  const status = emailStatus === 'blocked' || tuiStatus === 'blocked' ? 'blocked'
    : emailStatus === tuiStatus ? emailStatus : 'mixed';
  const fallbackSurfaces = /** @type {const} */ (['email', 'tui']);
  const stage2 = { status, fallbackSurfaces: fallbackSurfaces.filter((id) => surfaces[id].selectedStage === 'stage1') };
  const report = { ready: blockers.length === 0, blockers, warnings, surfaces, stage1, stage2, revision };
  return { ...report, summaryText: formatTier1Summary(report) };
}

/** @typedef {{ ready: boolean, revision: string | null, blockers: Issue[], warnings: Issue[],
 *   stage1: { ready: boolean }, stage2: { status: string, fallbackSurfaces: readonly string[] },
 *   surfaces: Record<Surface, ReturnType<typeof score>> }} Summary */

/** Format a report for plain-text output. @param {Summary} report */
export function formatTier1Summary(report) {
  const { ready, revision, stage1, stage2, surfaces, blockers, warnings } = report;
  const fallback = stage2.fallbackSurfaces.map((id) => TITLES[id]).join(', ');
  const lines = [
    `Tier 1 ${ready ? 'READY' : 'BLOCKED'} (revision ${revision ?? 'missing'})`,
    `Stage 1 Safe Checkpoint - ${stage1.ready ? 'ready' : 'blocked'}`,
    `Stage 2 Visual Taste - ${stage2.status}${fallback ? ` (Stage 1 fallback for ${fallback})` : ''}`,
    ...SURFACES.map((id) => {
      const { selectedStage, stage2 } = surfaces[id];
      const selected = selectedStage === 'stage2' ? 'Stage 2' : selectedStage === 'stage1' ? 'Stage 1' : 'blocked';
      return `${TITLES[id]} - ${selected}${id === 'web' ? '' : ` (taste ${stage2.status})`}`;
    }),
  ];
  for (const [label, issues] of /** @type {const} */ ([['Blocker', blockers], ['Warning', warnings]])) {
    for (const { surface, stage, code, message, path, blockId, client } of issues) {
      const context = [surface ? TITLES[surface] : 'Tier 1', stage === 'stage1' ? 'Stage 1' : 'Stage 2',
        client, path ?? blockId].filter(Boolean).join(', ');
      lines.push(`${label} [${context}] ${code} - ${message}`);
    }
  }
  // Evidence can contain caller-supplied identifiers and text. Keep it on one line without terminal controls.
  return lines.map((line) => line.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')).join('\n');
}
