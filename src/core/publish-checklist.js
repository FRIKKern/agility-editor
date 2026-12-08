import { createCheckpointStore, loadCheckpoint, saveCheckpoint } from '../history/checkpoint-store.js';
import { copyData, isDataRecord } from '../model/intent.js';
import { isTier1Surface, normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { planSurfaceBuild } from '../ops/surface-plan.js';
import { auditUniversalA11y } from './a11y-audit.js';

/** @typedef {typeof TIER1_SURFACE_IDS[number]} Surface */
/** @typedef {'checkpoint' | 'binding' | 'accessibility' | 'parity'} Kind */
/** @typedef {Readonly<{ code: string, path: string, message: string }>} Finding */
/** @typedef {Readonly<{ kind: Kind, surface: Surface | null, ok: boolean, issues: readonly Finding[] }>} Check */
/** @typedef {Readonly<{ checkpointId: string | null, ready: boolean, checks: readonly Check[] }>} Checklist */

const built = new WeakSet();

const nonempty = (/** @type {unknown} */ value) => typeof value === 'string' && value.trim().length > 0;
const descriptor = (value, key) => value !== null && typeof value === 'object'
  ? Object.getOwnPropertyDescriptor(value, key) : undefined;
const own = (value, key) => {
  const slot = descriptor(value, key);
  return slot && Object.hasOwn(slot, 'value') ? slot.value : undefined;
};

/** @param {string} code @param {string} path @param {string} message @returns {Finding} */
function finding(code, path, message) {
  return { code, path, message };
}

/** @param {Kind} kind @param {Surface | null} surface @param {Finding[]} issues @returns {Check} */
function check(kind, surface, issues) {
  return Object.freeze({
    kind, surface, ok: issues.length === 0, issues: Object.freeze(issues.map((issue) => Object.freeze(issue))),
  });
}

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

function readSource(input) {
  const doc = copyData(own(input, 'doc'), 'doc', invalid);
  const schema = copyData(own(input, 'schema'), 'schema', invalid);
  const fields = own(doc, 'fields');
  const values = copyData(descriptor(input, 'values') ? own(input, 'values') : fields, 'values', invalid);
  if (!isDataRecord(doc) || !isDataRecord(values)) invalid('source', 'expected a document and field value record');
  if (Object.hasOwn(doc, 'fields') && JSON.stringify(fields) !== JSON.stringify(values))
    invalid('doc.fields', 'embedded and explicit field values must agree');
  return { docId: own(input, 'docId'), doc, schema, values };
}

/** @param {ReturnType<typeof readSource> | undefined} source @param {unknown} input @param {unknown} id */
function verifyCheckpoint(source, input, id) {
  try {
    const store = own(input, 'checkpointStore');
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

function authoredView(doc) {
  if (!Object.hasOwn(doc, 'sections') || Object.hasOwn(doc, 'blocks')) return doc;
  const { sections } = doc;
  const blocks = Array.isArray(sections) ? sections.map((section) =>
    isDataRecord(section) && !Object.hasOwn(section, 'type') ? { ...section, type: 'section' } : section) : sections;
  return { ...doc, blocks };
}

// The planner walks section children. Give it all authored blocks, including children of other block types.
function flattenBlocks(blocks) {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.flatMap((block) => isDataRecord(block) && Array.isArray(block.blocks)
    ? [{ ...block, blocks: [] }, ...flattenBlocks(block.blocks)] : [block]);
}

function bindingIssues(view, schema, values) {
  const plan = planSurfaceBuild({ blocks: flattenBlocks(view.blocks) }, { surfaces: ['web'], schema, values });
  const issues = plan.diagnostics.map(({ code, path, message }) => finding(code, path, message));
  const references = new Set(plan.requiredFields.map(({ field }) => field));
  for (const field of references) {
    const value = field.split('.').reduce(own, values);
    const path = `values.${field}`;
    if (value == null && !issues.some((issue) => issue.path === path))
      issues.push(finding('binding-value-missing', path, 'Store a live value for this referenced field.'));
  }
  return issues;
}

function withFieldNamespace(blocks) {
  if (!Array.isArray(blocks)) return blocks;
  return blocks.map((block) => {
    if (!isDataRecord(block)) return block;
    const binding = own(block, 'binding');
    const field = own(binding, 'field');
    return { ...block, ...(typeof field === 'string' && { binding: { ...binding, field: `values.${field}` } }),
      ...(Object.hasOwn(block, 'blocks') && { blocks: withFieldNamespace(block.blocks) }) };
  });
}

function webAccessibility(view, schema, values) {
  // Keep document properties distinct from field names when the audit reads values from its root.
  const doc = { values, blocks: withFieldNamespace(own(view, 'blocks')), focusTrap: own(view, 'focusTrap') };
  const namespaced = { fields: schema.fields.map((field) => ({ ...field, name: `values.${field.name}` })) };
  return auditUniversalA11y(doc, { schema: namespaced }).issues.map(({ code, blockId, message }) =>
    finding(code, blockId === null ? 'doc' : `doc.blocks.${blockId}`, message));
}

/** @param {Finding} onError @param {() => Finding[]} audit */
function auditIssues(onError, audit) {
  try {
    return audit();
  } catch {
    return [onError];
  }
}

/** @param {unknown} reports @param {Surface} surface @param {'parity' | 'accessibility'} kind
 * @param {unknown} id @returns {Finding[]}
 */
function reportIssues(reports, surface, kind, id) {
  if (!isDataRecord(reports) || !Reflect.ownKeys(reports).every(isTier1Surface))
    return [finding('report-data', 'reports', 'Supply a report map keyed by Tier-1 surface.')];
  const canonical = descriptor(reports, surface);
  if (surface === 'email' && canonical && descriptor(reports, 'mail'))
    return [finding('surface-alias', 'reports.email', 'Supply a single report entry for Email.')];
  const evidence = own(reports, surface === 'email' && !canonical ? 'mail' : surface);
  const path = `reports.${surface}.${kind}`;
  const report = own(evidence, kind);
  if (!isDataRecord(evidence) || !isDataRecord(report))
    return [finding('report-missing', path, 'Supply the surface audit report.')];
  const token = own(report, 'surface');
  if (!isTier1Surface(token) || normalizeSurfaceId(token) !== surface)
    return [finding('report-surface', path, 'The report must name the surface it covers.')];
  if (!nonempty(id) || own(evidence, 'checkpointId') !== id)
    return [finding('report-checkpoint', path, 'The report must cover the selected Stage 1 checkpoint.')];
  const issues = own(report, 'issues');
  if (!Array.isArray(issues)) return [finding('report-issues', path, 'Supply the report’s list of findings.')];

  const findings = copyData(issues, path, invalid).map((issue) => {
    const code = own(issue, 'code');
    const message = own(issue, 'message');
    const at = own(issue, 'path');
    const blockId = own(issue, 'blockId');
    if (!nonempty(code) || !nonempty(message)) invalid(path, 'expected a finding code and message');
    return finding(code, nonempty(at) ? at : nonempty(blockId) ? `${path}.${blockId}` : path, message);
  });
  if (findings.length || own(report, 'ok') === true) return findings;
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
  /** @type {Check[]} */ const checks = [];
  /** @type {ReturnType<typeof readSource> | undefined} */ let source;
  /** @type {unknown} */ let options;
  /** @type {unknown} */ let selectedId, reports;
  try {
    if (isDataRecord(input)) {
      options = input;
      selectedId = own(options, 'checkpointId');
      reports = own(options, 'reports');
      source = readSource(options);
    }
  } catch {
    // Keep collecting blockers even when the source is malformed.
  }
  const checkpoint = verifyCheckpoint(source, options, selectedId);
  const checkpointId = typeof checkpoint === 'string' ? checkpoint : null;
  checks.push(check('checkpoint', null, typeof checkpoint === 'string' ? [] : [checkpoint]));

  const view = source && authoredView(source.doc);
  const dataIssue = finding('source-data', 'doc', 'Supply plain document, schema and field value data.');
  checks.push(check('binding', 'web', source ? auditIssues(dataIssue, () =>
    bindingIssues(view, source.schema, source.values)) : [dataIssue]));
  checks.push(check('accessibility', 'web', source ? auditIssues(dataIssue, () =>
    webAccessibility(view, source.schema, source.values)) : [dataIssue]));

  for (const surface of TIER1_SURFACE_IDS) {
    const invalidReport = finding('report-data', `reports.${surface}`, 'Supply plain Tier-1 surface report data.');
    const report = (/** @type {'parity' | 'accessibility'} */ kind) =>
      auditIssues(invalidReport, () => reportIssues(reports, surface, kind, selectedId));
    checks.push(check('parity', surface, report('parity')));
    if (surface !== 'web') checks.push(check('accessibility', surface, report('accessibility')));
  }

  const checklist = Object.freeze({ checkpointId, ready: checks.every(({ ok }) => ok), checks: Object.freeze(checks) });
  built.add(checklist);
  return checklist;
}

/** Evaluate an immutable checklist produced by buildPublishChecklist. @param {unknown} checklist */
export function evaluatePublishGate(checklist) {
  const checks = checklist !== null && typeof checklist === 'object' && built.has(checklist)
    ? /** @type {Checklist} */ (checklist).checks
    : [check('checkpoint', null, [finding('checklist-invalid', 'checklist', 'Build the publish checklist first.')])];
  const blockers = checks.flatMap(({ kind, surface, issues }) =>
    issues.map((issue) => Object.freeze({ kind, surface, ...issue })));
  return Object.freeze({ allowed: blockers.length === 0, blockers: Object.freeze(blockers) });
}

/** Return blocker messages in checklist order. @param {unknown} checklist */
export function summarizeBlockers(checklist) {
  const messages = evaluatePublishGate(checklist).blockers.map(({ surface, path, message }) =>
    `${surface ? `${surface} · ` : ''}${path} — ${message}`);
  return Object.freeze([...new Set(messages)]);
}
