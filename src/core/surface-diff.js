import { fieldPath } from '../model/binding.js';
import { copyData, isDataRecord } from '../model/intent.js';

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const VISUAL_KEYS = /** @type {const} */ (['spacing', 'framing', 'layout']);
const CHECKS = /** @type {const} */ (['snapshot', 'block-identity', 'reading-order', 'canonical-prose', 'bindings']);
const MODES = ['text', 'rich', 'media', 'link', 'value'];

/** @typedef {(typeof SURFACES)[number]} Surface */
/** @typedef {null | boolean | number | string | readonly unknown[] | Readonly<Record<string, unknown>>} Data */
/** @typedef {Partial<Record<(typeof VISUAL_KEYS)[number], Data>>} Visual */
/** @typedef {import('../model/binding.js').FieldBinding & Readonly<Record<string, unknown>>} Binding */
/** @typedef {{ id: string, prose: Data, bindings?: readonly Binding[], visual?: Visual }} Block */
/** @typedef {{ blocks: readonly Block[], readingOrder?: readonly string[], bindings?: readonly Binding[],
 *   visual?: Visual }} Snapshot */
/** @typedef {Record<Surface, Snapshot>} Stage */
/** @typedef {'checkpoint' | 'candidate'} Side */
/** @typedef {(typeof CHECKS)[number]} Check */
/** @typedef {{ check: Check, code: string, side: Side, path?: string, message?: string,
 *   blockId?: string, field?: string }} Violation */
/** @typedef {{ kind: (typeof VISUAL_KEYS)[number], blockId?: string, checkpoint?: Data, candidate?: Data }} Delta */
/** @typedef {(path: string, message: string) => never} Invalid */

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && value.trim().length > 0;
// copyData sorts record keys. Array order and exact prose, including authored spacing, remain significant.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// A copy is plain data, so only its own keys count: one it lacks is absent, even if Object.prototype holds it.
/** @param {object} record @param {string} key @returns {any} */
const own = (record, key) => Object.hasOwn(record, key) ? record[key] : undefined;

/** @param {unknown} rows @param {string} path @param {Invalid} invalid @returns {Binding[]} */
function readBindings(rows, path, invalid) {
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) invalid(path, 'Expected a list of document field bindings.');
  const fields = new Map();
  for (const [index, row] of rows.entries()) {
    const at = `${path}[${index}]`;
    const [field, mode, fallback] = isDataRecord(row) ? ['field', 'mode', 'fallback'].map((key) => own(row, key)) : [];
    if (!isDataRecord(row) || !fieldPath(field) ||
        (mode !== undefined && (typeof mode !== 'string' || !MODES.includes(mode))) ||
        (fallback !== undefined && typeof fallback !== 'string')) {
      invalid(at, 'Expected a safe field path and valid binding metadata.');
    }
    if (fields.has(field)) invalid(at, 'A field may appear only once per owner.');
    fields.set(field, row);
  }
  return [...fields.keys()].sort().map((field) => fields.get(field));
}

/** @param {unknown} value @param {string} path @param {Invalid} invalid @returns {Visual} */
function readVisual(value, path, invalid) {
  if (value === undefined) return {};
  if (!isDataRecord(value) || Object.keys(value).some((key) => !VISUAL_KEYS.some((kind) => kind === key))) {
    invalid(path, 'Expected spacing, framing or layout evidence.');
  }
  return value;
}

/** @param {unknown} input @param {Side} side @param {Violation[]} violations */
function readSnapshot(input, side, violations) {
  const malformed = new Error('Invalid surface snapshot');
  /** @type {Invalid} */
  const invalid = (path, message) => {
    violations.push({ check: 'snapshot', code: 'invalid-snapshot', side, path, message });
    throw malformed;
  };
  try {
    const data = copyData(input, 'snapshot', invalid);
    const rows = isDataRecord(data) ? own(data, 'blocks') : undefined;
    if (!Array.isArray(rows) || !rows.length) invalid('snapshot.blocks', 'Expected a nonempty block list.');

    /** @type {Map<string, Block>} */
    const blocks = new Map();
    for (const [index, row] of rows.entries()) {
      const at = `snapshot.blocks[${index}]`;
      const id = isDataRecord(row) ? own(row, 'id') : undefined;
      if (!named(id) || blocks.has(id)) invalid(at, 'Each block needs a unique canonical ID.');
      if (!Object.hasOwn(row, 'prose')) invalid(`${at}.prose`, 'Supply canonical prose or null.');
      blocks.set(id, { id, prose: /** @type {Data} */ (row.prose),
        bindings: readBindings(own(row, 'bindings'), `${at}.bindings`, invalid),
        visual: readVisual(own(row, 'visual'), `${at}.visual`, invalid) });
    }

    const listed = own(data, 'readingOrder');
    const order = listed === undefined ? [...blocks.keys()] : listed;
    if (!Array.isArray(order) || order.length !== blocks.size || new Set(order).size !== blocks.size ||
        !order.every((id) => blocks.has(id))) {
      invalid('snapshot.readingOrder', 'Reading order must list every canonical ID once.');
    }
    const evidence = { readingOrder: order, bindings: readBindings(own(data, 'bindings'), 'snapshot.bindings', invalid),
      visual: readVisual(own(data, 'visual'), 'snapshot.visual', invalid) };
    return { blocks, evidence };
  } catch (error) {
    // copyData throws a fresh TypeError for a proxy whose trap throws: that input is refused as data, never thrown.
    if (error !== malformed) {
      violations.push({ check: 'snapshot', code: 'invalid-snapshot', side, path: 'snapshot',
        message: 'Expected JSON data that can be read.' });
    }
    return null;
  }
}

/** @param {readonly Binding[]} checkpoint @param {readonly Binding[]} candidate @param {Violation[]} violations
 * @param {string} [blockId]
 */
function compareBindings(checkpoint, candidate, violations, blockId) {
  const byField = (rows) => new Map(rows.map((row) => [row.field, row]));
  const before = byField(checkpoint);
  const after = byField(candidate);
  for (const field of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    if (same(before.get(field), after.get(field))) continue;
    const code = !after.has(field) ? 'missing-binding' : !before.has(field) ? 'added-binding' : 'changed-binding';
    violations.push({ check: 'bindings', code, side: 'candidate', field, ...(blockId !== undefined && { blockId }) });
  }
}

/** @param {Visual} checkpoint @param {Visual} candidate @param {Delta[]} deltas @param {string} [blockId] */
function compareVisual(checkpoint, candidate, deltas, blockId) {
  for (const kind of VISUAL_KEYS) {
    const before = own(checkpoint, kind);
    const after = own(candidate, kind);
    if (same(before, after)) continue;
    deltas.push({ kind, ...(blockId !== undefined && { blockId }),
      ...(before !== undefined && { checkpoint: before }), ...(after !== undefined && { candidate: after }) });
  }
}

/** @param {string[]} checkpoint @param {string[]} candidate @param {Violation[]} violations */
function compareOrder(checkpoint, candidate, violations) {
  const before = new Set(checkpoint);
  const after = new Set(candidate);
  const shared = checkpoint.filter((id) => after.has(id));
  candidate.filter((id) => before.has(id)).forEach((blockId, index) => {
    if (blockId !== shared[index]) {
      violations.push({ check: 'reading-order', code: 'changed-order', side: 'candidate', blockId });
    }
  });
}

/** @param {Surface} surface @param {unknown} stage1 @param {unknown} stage2 */
function compareSurface(surface, stage1, stage2) {
  /** @type {Violation[]} */ const violations = [];
  /** @type {Delta[]} */ const visualDeltas = [];
  const before = readSnapshot(stage1, 'checkpoint', violations);
  const after = readSnapshot(stage2, 'candidate', violations);
  const checkpoint = before?.evidence ?? null;
  const candidate = after?.evidence ?? null;
  const ids = new Set([...(checkpoint?.readingOrder ?? []), ...(candidate?.readingOrder ?? [])]);
  const blocks = [...ids].map((id) => ({ id,
    checkpoint: before?.blocks.get(id) ?? null, candidate: after?.blocks.get(id) ?? null }));

  const comparable = checkpoint !== null && candidate !== null;
  if (comparable) {
    compareOrder(checkpoint.readingOrder, candidate.readingOrder, violations);
    compareBindings(checkpoint.bindings, candidate.bindings, violations);
    compareVisual(checkpoint.visual, candidate.visual, visualDeltas);
    for (const { id: blockId, checkpoint: left, candidate: right } of blocks) {
      if (!left || !right) {
        const code = left ? 'missing-block' : 'added-block';
        violations.push({ check: 'block-identity', code, side: 'candidate', blockId });
        continue;
      }
      if (!same(left.prose, right.prose)) {
        violations.push({ check: 'canonical-prose', code: 'changed-prose', side: 'candidate', blockId });
      }
      compareBindings(left.bindings, right.bindings, violations, blockId);
      compareVisual(left.visual, right.visual, visualDeltas, blockId);
    }
  }

  const blocked = violations.length > 0;
  const approvalChecklist = [
    ...CHECKS.map((check) => ({ check,
      status: violations.some((item) => item.check === check) ? 'failed' : comparable ? 'passed' : 'blocked' })),
    { check: 'visual-review', status: blocked ? 'blocked' : visualDeltas.length ? 'pending' : 'clear' },
  ];
  const rollbackChecklist = [
    { action: checkpoint ? 'restore-checkpoint' : 'rebuild-checkpoint', status: blocked ? 'required' : 'available' },
    { action: 'verify-restored-checkpoint', status: blocked ? 'required' : 'available' },
  ];
  const decision = !checkpoint ? 'checkpoint-unavailable' : blocked ? 'rollback-to-stage-1' : 'review-stage-2';
  return {
    surface, decision, checkpoint, candidate, blocks, visualDeltas, violations, approvalChecklist, rollbackChecklist,
  };
}

/**
 * Compare normalized Stage 1 and Stage 2 snapshots of the same revision within each Tier-1 surface.
 * Block IDs are canonical across projections. List blocks in authored order or supply an explicit readingOrder.
 * Prose is exact, including inside structured content. Use null when a block has no canonical prose.
 * Bindings are keyed by field within their owner. Visual evidence stays in the surface's own units.
 * Pairs follow checkpoint reading order, then candidate-only blocks follow candidate reading order.
 * Passing invariants leave approval with the reviewer. Rollback entries describe actions for the caller.
 * @param {Stage} checkpoint @param {Stage} candidate
 */
export function buildSurfaceDiff(checkpoint, candidate) {
  // One own data read per surface. An accessor holds no own value; a stage whose trap throws holds no snapshot.
  const snapshot = (stage, surface) => {
    try {
      const entry = Object.getOwnPropertyDescriptor(stage ?? {}, surface);
      return entry && Object.hasOwn(entry, 'value') ? entry.value : undefined;
    } catch {
      return undefined;
    }
  };
  const comparisons = SURFACES.map((surface) =>
    compareSurface(surface, snapshot(checkpoint, surface), snapshot(candidate, surface)));
  const decisions = comparisons.map(({ decision }) => decision);
  const decision = decisions.includes('checkpoint-unavailable') ? 'checkpoint-unavailable'
    : decisions.includes('rollback-to-stage-1') ? 'rollback-to-stage-1' : 'review-stage-2';
  return { decision, comparisons };
}
