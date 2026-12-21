// The publish checklist, beside page code that may replace an Object, Array, String, JSON, Set or WeakSet member:
// the caller's input, reports, evidence and findings are read once per call as own data through one reader
// (publish-checklist-read.js), and lists are walked by index, so no live member decides a check.
import { createCheckpointStore, loadCheckpoint, saveCheckpoint } from '../history/checkpoint-store.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { append, finding, invalid, nonempty, reader } from './publish-checklist-read.js';
import { authoredView, bindingIssues, readSource, webAccessibility } from './publish-checklist-source.js';

/** @typedef {typeof TIER1_SURFACE_IDS[number]} Surface */
/** @typedef {'checkpoint' | 'binding' | 'accessibility' | 'parity'} Kind */
/** @typedef {Readonly<{ code: string, path: string, message: string }>} Finding */
/** @typedef {Readonly<{ kind: Kind, surface: Surface | null, ok: boolean, issues: readonly Finding[] }>} Check */
/** @typedef {Readonly<{ checkpointId: string | null, ready: boolean, checks: readonly Check[] }>} Checklist */
/** @typedef {import('./publish-checklist-read.js').Reader} Reader */
/** @typedef {import('./publish-checklist-source.js').Source} Source */

const apply = Reflect.apply, freeze = Object.freeze, hasOwn = Object.hasOwn, create = Object.create;
const weakAdd = WeakSet.prototype.add, weakHas = WeakSet.prototype.has, built = Reflect.construct(WeakSet, []);

/** @param {object} value @param {string} key */
const owns = (value, key) => apply(hasOwn, undefined, [value, key]);
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const object = (value) => value !== null && typeof value === 'object';

/** @param {Reader} read @param {Source | undefined} source @param {unknown} input @param {unknown} id */
function verifyCheckpoint(read, source, input, id) {
  try {
    // The store is the caller's own: a store createCheckpointStore made is known by identity.
    const store = read.own(input, 'checkpointStore');
    if (typeof id !== 'string' || !nonempty(id) || store === undefined)
      return finding('checkpoint-missing', 'checkpointId', 'Select a stored Stage 1 Safe Checkpoint.');
    const checked = createCheckpointStore(store);
    if (loadCheckpoint(checked, id)?.stage !== 1)
      return finding('checkpoint-stage', 'checkpointId', 'The selected checkpoint must exist at Stage 1.');
    if (source && saveCheckpoint(checked, { stage: 1, ...source }).id === id) return id;
    return finding('checkpoint-stale', 'checkpointId', 'The checkpoint must match the current document and fields.');
  } catch {
    return finding('checkpoint-invalid', 'checkpointStore', 'Verify the checkpoint store and current source data.');
  }
}

/** @param {Kind} kind @param {Surface | null} surface @param {Finding[]} issues @returns {Check} */
function check(kind, surface, issues) {
  /** @type {Finding[]} */ const frozen = [];
  for (let i = 0; i < issues.length; i++) append(frozen, freeze(issues[i]));
  return freeze({ kind, surface, ok: issues.length === 0, issues: freeze(frozen) });
}

/** @param {Finding} onError @param {() => Finding[]} audit */
function auditIssues(onError, audit) {
  try {
    return audit();
  } catch {
    return [onError];
  }
}

/** @param {Reader} read @param {unknown} reports @param {Surface} surface @param {'parity' | 'accessibility'} kind
 * @param {unknown} id @returns {Finding[]}
 */
function reportIssues(read, reports, surface, kind, id) {
  let keyed = read.record(reports);
  const keys = keyed ? read.keys(/** @type {object} */ (reports)) : [];
  for (let i = 0; keyed && i < keys.length; i++) if (!isTier1Surface(keys[i])) keyed = false;
  if (!keyed) return [finding('report-data', 'reports', 'Supply a report map keyed by Tier-1 surface.')];
  const canonical = read.has(reports, surface);
  if (surface === 'email' && canonical && read.has(reports, 'mail'))
    return [finding('surface-alias', 'reports.email', 'Supply a single report entry for Email.')];
  const evidence = read.own(reports, surface === 'email' && !canonical ? 'mail' : surface);
  const path = `reports.${surface}.${kind}`;
  const report = read.own(evidence, kind);
  if (!read.record(evidence) || !read.record(report))
    return [finding('report-missing', path, 'Supply the surface audit report.')];
  const token = read.own(report, 'surface');
  if (!isTier1Surface(token) || normalizeSurfaceId(token) !== surface)
    return [finding('report-surface', path, 'The report must name the surface it covers.')];
  if (!nonempty(id) || read.own(evidence, 'checkpointId') !== id)
    return [finding('report-checkpoint', path, 'The report must cover the selected Stage 1 checkpoint.')];
  const issues = read.own(report, 'issues');
  if (!read.list(issues)) return [finding('report-issues', path, 'Supply the report’s list of findings.')];

  const copies = /** @type {unknown[]} */ (read.copy(issues, path, invalid));
  /** @type {Finding[]} */ const findings = [];
  for (let i = 0; i < copies.length; i++) {
    const issue = copies[i], code = read.own(issue, 'code'), message = read.own(issue, 'message');
    const at = read.own(issue, 'path'), blockId = read.own(issue, 'blockId');
    if (!nonempty(code) || !nonempty(message)) invalid(path, 'expected a finding code and message');
    append(findings, finding(/** @type {string} */ (code), nonempty(at) ? /** @type {string} */ (at)
      : nonempty(blockId) ? `${path}.${blockId}` : path, /** @type {string} */ (message)));
  }
  if (findings.length || read.own(report, 'ok') === true) return findings;
  return [finding('report-failed', path, 'The surface audit did not pass.')];
}

/**
 * Check { docId, doc, schema, values, checkpointStore, checkpointId, reports } for one authored revision.
 * Values may come from doc.fields. Each surface entry in reports supplies { checkpointId, parity }.
 * Email and TUI also supply accessibility for their projections. Web accessibility runs on the source.
 * Reports use { surface, ok, issues } from the surface audits and describe the artifacts to be published.
 * @param {unknown} input @returns {Checklist}
 */
export function buildPublishChecklist(input) {
  const read = reader();
  /** @type {Check[]} */ const checks = [];
  /** @type {Source | undefined} */ let source;
  /** @type {unknown} */ let options, selectedId, reports;
  try {
    if (read.record(input)) {
      options = input;
      selectedId = read.own(options, 'checkpointId');
      reports = read.own(options, 'reports');
      source = readSource(read, options);
    }
  } catch {
    // Keep collecting blockers even when the source is malformed.
  }
  const checkpoint = verifyCheckpoint(read, source, options, selectedId);
  const checkpointId = typeof checkpoint === 'string' ? checkpoint : null;
  append(checks, check('checkpoint', null, typeof checkpoint === 'string' ? [] : [checkpoint]));

  const view = source && authoredView(source.doc);
  const dataIssue = finding('source-data', 'doc', 'Supply plain document, schema and field value data.');
  append(checks, check('binding', 'web', source ? auditIssues(dataIssue, () =>
    bindingIssues(read, view, source.schema, source.values)) : [dataIssue]));
  append(checks, check('accessibility', 'web', source ? auditIssues(dataIssue, () =>
    webAccessibility(read, view, source.schema, source.values)) : [dataIssue]));

  for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) {
    const surface = TIER1_SURFACE_IDS[i];
    const invalidReport = finding('report-data', `reports.${surface}`, 'Supply plain Tier-1 surface report data.');
    const report = (/** @type {'parity' | 'accessibility'} */ kind) =>
      auditIssues(invalidReport, () => reportIssues(read, reports, surface, kind, selectedId));
    append(checks, check('parity', surface, report('parity')));
    if (surface !== 'web') append(checks, check('accessibility', surface, report('accessibility')));
  }

  let ready = true;
  for (let i = 0; i < checks.length; i++) if (!checks[i].ok) ready = false;
  const checklist = freeze({ checkpointId, ready, checks: freeze(checks) });
  apply(weakAdd, built, [checklist]);
  return checklist;
}

/** Evaluate an immutable checklist produced by buildPublishChecklist. @param {unknown} checklist */
export function evaluatePublishGate(checklist) {
  const checks = object(checklist) && apply(weakHas, built, [checklist])
    ? /** @type {Checklist} */ (checklist).checks
    : [check('checkpoint', null, [finding('checklist-invalid', 'checklist', 'Build the publish checklist first.')])];
  /** @type {Readonly<Finding & { kind: Kind, surface: Surface | null }>[]} */ const blockers = [];
  for (let i = 0; i < checks.length; i++) {
    const { kind, surface, issues } = checks[i];
    for (let j = 0; j < issues.length; j++) append(blockers, freeze({ kind, surface, ...issues[j] }));
  }
  return freeze({ allowed: blockers.length === 0, blockers: freeze(blockers) });
}

/** Return blocker messages in checklist order. @param {unknown} checklist */
export function summarizeBlockers(checklist) {
  const { blockers } = evaluatePublishGate(checklist);
  /** @type {Record<string, true>} */ const seen = create(null);
  /** @type {string[]} */ const messages = [];
  for (let i = 0; i < blockers.length; i++) {
    const { surface, path, message } = blockers[i];
    const line = `${surface ? `${surface} · ` : ''}${path} — ${message}`;
    if (owns(seen, line)) continue;
    seen[line] = true;
    append(messages, line);
  }
  return freeze(messages);
}
