import { append, focusFindings, itemAt, oneCall, plain, put, readList, readOwn, readStats, revisionId, text }
  from './tier1-report-read.js';
import { formatTier1Summary } from './tier1-summary.js';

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
/** @typedef {import('./tier1-report-read.js').Own} Own */
/** The document stats as read once.
 * @typedef {import('./tier1-report-read.js').Stats} Read */

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);

export { formatTier1Summary };

/** @param {unknown} surface */
const surfaceId = (surface) => surface === 'mail' ? 'email' : surface;

/** @param {Surface} surface @param {Stage} stage @param {string | null} revision @param {boolean} present
 * @param {Own} given the evidence, read once @param {Issue[]} blockers @param {{ stats?: Read }} found
 */
function inspect(surface, stage, revision, present, given, blockers, found) {
  const evidence = given.data, supplied = revisionId(evidence.revision);
  /** @type {Record<string, boolean>} */
  const checks = {};
  const mark = (check, code, message) => append(blockers, { surface, stage, check, code, message });
  const start = blockers.length;
  const view = { revision: supplied, ready: false, checks, metrics: {
    parity: /** @type {Parity['metrics'] | null} */ (null),
    gmail: /** @type {Compatibility['gmail']} */ (null),
    tui: /** @type {Pick<TuiFlow, 'viewport' | 'contentRows'> | null} */ (null),
  } };
  if (!present) {
    mark('revision', 'missing-evidence', 'Collect surface evidence for the current revision.');
    return view;
  }
  if (!revision || supplied !== revision) {
    mark('revision', supplied ? 'stale-revision' : 'missing-revision',
      'Regenerate this surface report for the current revision.');
    return view;
  }
  put(checks, 'revision', true);

  /** @param {string} check @param {string} label @param {boolean} ok @param {unknown} given */
  function audit(check, label, ok, given) {
    const findings = readList(given);
    if (!findings) {
      mark(check, 'missing-report', `Provide the ${label} report for this surface.`);
    } else if (!findings.length && !ok) {
      mark(check, 'failed-report', `Rerun the ${label} check and include its findings.`);
    } else {
      for (let i = 0; i < findings.length; i++) {
        const issue = plain(readOwn(itemAt(findings, i)));
        put(issue, 'surface', surface);
        put(issue, 'stage', stage);
        put(issue, 'check', check);
        append(blockers, /** @type {Issue} */ (issue));
      }
    }
    put(checks, check, ok && findings !== null && findings.length === 0);
  }

  const a11yGiven = evidence.a11y, a11y = readOwn(a11yGiven).data;
  if (a11yGiven && surfaceId(a11y.surface) !== surface) {
    mark('a11y', 'wrong-surface', 'Supply an accessibility audit for this surface.');
    put(checks, 'a11y', false);
  } else audit('a11y', 'accessibility audit', a11y.ok === true, a11y.issues);

  if (surface !== 'web') {
    const parityGiven = evidence.parity, parity = readOwn(parityGiven).data;
    if (parityGiven && surfaceId(parity.surface) !== surface) {
      mark('parity', 'wrong-surface', 'Compare this projection with the current Web source.');
      put(checks, 'parity', false);
    } else {
      audit('parity', 'structural parity audit', parity.ok === true && !!parity.metrics, parity.issues);
      if (parity.metrics) view.metrics.parity = /** @type {Parity['metrics']} */ (plain(readOwn(parity.metrics)));
    }
    if (stage === 'stage2') {
      const translation = readOwn(evidence.translation).data;
      audit('taste', 'taste translation', translation.ok === true, translation.violations);
    }
  }

  if (surface === 'email') {
    const compatibility = readOwn(evidence.compatibility).data;
    audit('compatibility', 'Email client compatibility', compatibility.ok === true && compatibility.gmail != null,
      compatibility.findings);
    if (compatibility.gmail) {
      view.metrics.gmail = /** @type {Compatibility['gmail']} */ (plain(readOwn(compatibility.gmail)));
    }
  }
  if (surface === 'tui') {
    const flow = readOwn(evidence.flow).data, order = readList(flow.focusOrder), listed = readList(flow.findings);
    const audited = order && order.length > 0 && listed && flow.viewport ? focusFindings(order, flow.focusLinks) : null;
    if (audited) {
      /** @type {unknown[]} */ const findings = [];
      for (let i = 0; i < listed.length; i++) append(findings, itemAt(listed, i));
      for (let i = 0; i < audited.length; i++) append(findings, audited[i]);
      audit('tui-flow', 'TUI flow', findings.length === 0, findings);
      const viewport = /** @type {TuiFlow['viewport']} */ (plain(readOwn(flow.viewport)));
      view.metrics.tui = { viewport, contentRows: /** @type {number} */ (flow.contentRows) };
    } else audit('tui-flow', 'TUI reading and focus flow', false, undefined);
  }
  if (surface === 'web') {
    found.stats = readStats(evidence.stats);
    put(checks, 'stats', found.stats.ok);
    if (!found.stats.ok) mark('stats', 'missing-report', 'Measure document and field health for the Web source.');
  }
  view.ready = blockers.length === start;
  return view;
}

/** @param {Surface} surface @param {unknown} given @param {string | null} revision
 * @param {Issue[]} blockers @param {Issue[]} warnings @param {{ stats?: Read }} found
 */
function score(surface, given, revision, blockers, warnings, found) {
  const input = readOwn(given).data;
  const stage1 = inspect(surface, 'stage1', revision, !!input.stage1, readOwn(input.stage1), blockers, found);
  const overlayOwn = surface === 'web' ? null : readOwn(input.stage2);
  const decision = /** @type {Decision | undefined} */ (overlayOwn?.data.decision);
  const overlay = decision === 'use-stage-2' ? inspect(surface, 'stage2', revision, true, overlayOwn, blockers, found)
    : null;
  const status = surface === 'web' ? 'source' : overlay ? (overlay.ready ? 'approved' : 'blocked')
    : decision === 'rollback-to-stage-1' ? 'rejected' : 'pending';
  const ready = stage1.ready && status !== 'blocked';
  const selectedStage = ready ? (status === 'approved' ? 'stage2' : 'stage1') : null;
  if (selectedStage === 'stage1' && status === 'rejected') {
    append(warnings, { surface, stage: 'stage2', check: 'taste', code: 'taste-rejected',
      message: 'Use the Safe Checkpoint or revise the overlay and review it again.' });
  }
  return { ready, selectedStage, stage1, stage2: { status, decision: decision ?? null, evidence: overlay } };
}

/** @param {Read} stats @param {Issue[]} warnings */
function documentWarnings(stats, warnings) {
  const { declared, bound } = stats.fields.data;
  if (typeof declared === 'number' && typeof bound === 'number' && declared > bound) {
    append(warnings, { surface: 'web', stage: 'stage1', check: 'stats', code: 'unused-fields',
      message: `${declared - bound} declared fields lack a valid binding. Review the unused declarations.` });
  }
  for (let i = 0; i < stats.over.length; i++) {
    const item = itemAt(stats.over, i);
    if (item == null) continue;
    const { surface, metric, actual, limit } = readOwn(item).data;
    append(warnings, { surface: /** @type {Surface} */ (surface === 'mail' ? 'email' : surface), stage: 'stage1',
      check: 'stats', code: 'over-budget', path: /** @type {string} */ (metric),
      message: `Reduce estimated ${text(metric)} from ${text(actual)} to ${text(limit)} or less.` });
  }
}

/**
 * Aggregate revision-tagged audit results. Web Stage 1 is the authored source, including the document stats.
 * Compare each Email/TUI projection to that source. Supply a TUI flow plan with the routes used by the host.
 * Approval requires a visual comparison decision and current audits for that same overlay. A refinement,
 * rollback, or absent decision can release its verified Stage 1 checkpoint. Supply Email under one alias.
 * Every object of the input is read once, as own data: no getter, prototype key or trap of the caller's decides.
 * @param {Input} [input]
 */
export function buildTier1ReadinessReport(input) {
  return oneCall(() => build(input));
}

/** @param {Input} [input] */
function build(input) {
  const given = readOwn(input).data, revision = revisionId(given.revision);
  /** @type {Issue[]} */
  const blockers = [];
  /** @type {Issue[]} */
  const warnings = [];
  const reports = readOwn(given.surfaces).data;
  if (!revision) append(blockers, { surface: null, stage: 'stage1', check: 'revision',
    code: 'missing-release-revision', message: 'Supply the current source revision.' });
  const duplicateEmail = reports.email != null && reports.mail != null;
  if (duplicateEmail) append(blockers, { surface: 'email', stage: 'stage1', check: 'revision',
    code: 'duplicate-email', message: 'Provide a single Email report under email or mail.' });

  const found = /** @type {{ stats?: Read }} */ ({ __proto__: null });
  const web = score('web', reports.web, revision, blockers, warnings, found);
  const email = score('email', duplicateEmail ? undefined : reports.email ?? reports.mail,
    revision, blockers, warnings, found);
  const tui = score('tui', reports.tui, revision, blockers, warnings, found);
  const doc = found.stats && found.stats.ok ? found.stats : null;
  if (doc) documentWarnings(doc, warnings);
  let webMetrics = null;
  if (doc) {
    webMetrics = plain(doc.web);
    put(webMetrics, 'fields', plain(doc.fields));
  }
  const surfaces = {
    web: { ...web, metrics: webMetrics },
    email: { ...email, metrics: doc ? plain(readOwn(doc.mail)) : null },
    tui: { ...tui, metrics: doc ? plain(readOwn(doc.tui)) : null },
  };
  let allReady = true;
  for (let i = 0; i < SURFACES.length; i++) allReady = allReady && surfaces[SURFACES[i]].stage1.ready;
  const stage1 = { ready: allReady };
  const emailStatus = email.stage2.status;
  const tuiStatus = tui.stage2.status;
  const status = emailStatus === 'blocked' || tuiStatus === 'blocked' ? 'blocked'
    : emailStatus === tuiStatus ? emailStatus : 'mixed';
  /** @type {('email' | 'tui')[]} */ const fallbackSurfaces = [];
  if (surfaces.email.selectedStage === 'stage1') append(fallbackSurfaces, 'email');
  if (surfaces.tui.selectedStage === 'stage1') append(fallbackSurfaces, 'tui');
  const stage2 = { status, fallbackSurfaces };
  const report = { ready: blockers.length === 0, blockers, warnings, surfaces, stage1, stage2, revision };
  return { ...report, summaryText: formatTier1Summary(report) };
}

/** @typedef {{ ready: boolean, revision: string | null, blockers: Issue[], warnings: Issue[],
 *   stage1: { ready: boolean }, stage2: { status: string, fallbackSurfaces: readonly string[] },
 *   surfaces: Record<Surface, ReturnType<typeof score>> }} Summary */

