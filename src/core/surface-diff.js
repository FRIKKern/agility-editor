// Stage 1 and Stage 2 snapshots compared per Tier-1 surface, beside page code that may replace an Array, Map, Set,
// JSON, String or Object member: each call reads both stages through one reader (surface-diff-read.js), so every
// object is read once as own data, and the comparison runs on that copy with indexed loops and tables of our own.
import { canon, plain, readSnapshot, VISUAL_KEYS } from './surface-diff-evidence.js';
import { has, own, push, put, reader, sorted } from './surface-diff-read.js';

const SURFACES = /** @type {const} */ (['web', 'email', 'tui']);
const CHECKS = /** @type {const} */ (['snapshot', 'block-identity', 'reading-order', 'canonical-prose', 'bindings']);

/** @typedef {(typeof SURFACES)[number]} Surface */
/** @typedef {null | boolean | number | string | readonly unknown[] | Readonly<Record<string, unknown>>} Data */
/** @typedef {Partial<Record<(typeof import('./surface-diff-evidence.js').VISUAL_KEYS)[number], Data>>} Visual */
/** @typedef {import('../model/binding.js').FieldBinding & Readonly<Record<string, unknown>>} Binding */
/** @typedef {{ id: string, prose: Data, bindings?: readonly Binding[], visual?: Visual }} Block */
/** @typedef {{ blocks: readonly Block[], readingOrder?: readonly string[], bindings?: readonly Binding[],
 *   visual?: Visual }} Snapshot */
/** @typedef {Record<Surface, Snapshot>} Stage */
/** @typedef {'checkpoint' | 'candidate'} Side */
/** @typedef {(typeof CHECKS)[number]} Check */
/** @typedef {{ check: Check, code: string, side: Side, path?: string, message?: string,
 *   blockId?: string, field?: string }} Violation */
/** @typedef {keyof Visual} VisualKey */
/** @typedef {{ kind: VisualKey, blockId?: string, checkpoint?: Data, candidate?: Data }} Delta */
/** @typedef {import('./surface-diff-evidence.js').Read} Read */

/** @param {unknown} a @param {unknown} b */
const same = (a, b) => canon(a) === canon(b);

/** @param {readonly Binding[]} rows */
function byField(rows) {
  /** @type {Record<string, Binding>} */ const table = { __proto__: null };
  for (let i = 0; i < rows.length; i++) put(table, /** @type {string} */ (rows[i].field), rows[i]);
  return table;
}

/** @param {readonly Binding[]} checkpoint @param {readonly Binding[]} candidate @param {Violation[]} violations
 * @param {string} [blockId]
 */
function compareBindings(checkpoint, candidate, violations, blockId) {
  const before = byField(checkpoint), after = byField(candidate);
  /** @type {string[]} */ const fields = [];
  /** @type {Record<string, true>} */ const met = { __proto__: null };
  for (let k = 0; k < 2; k++) {
    const rows = k === 0 ? checkpoint : candidate;
    for (let i = 0; i < rows.length; i++) {
      const field = /** @type {string} */ (rows[i].field);
      if (!has(met, field)) {
        put(met, field, true);
        push(fields, field);
      }
    }
  }
  sorted(fields);
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (same(own(before, field), own(after, field))) continue;
    const code = !has(after, field) ? 'missing-binding' : !has(before, field) ? 'added-binding' : 'changed-binding';
    push(violations, { check: 'bindings', code, side: 'candidate', field, ...(blockId !== undefined && { blockId }) });
  }
}

/** @param {Visual} checkpoint @param {Visual} candidate @param {Delta[]} deltas @param {string} [blockId] */
function compareVisual(checkpoint, candidate, deltas, blockId) {
  for (let i = 0; i < VISUAL_KEYS.length; i++) {
    const kind = VISUAL_KEYS[i], before = own(checkpoint, kind), after = own(candidate, kind);
    if (same(before, after)) continue;
    push(deltas, { kind, ...(blockId !== undefined && { blockId }),
      ...(before !== undefined && { checkpoint: /** @type {Data} */ (before) }),
      ...(after !== undefined && { candidate: /** @type {Data} */ (after) }) });
  }
}

/** @param {readonly string[]} ids */
function tableOf(ids) {
  /** @type {Record<string, true>} */ const table = { __proto__: null };
  for (let i = 0; i < ids.length; i++) put(table, ids[i], true);
  return table;
}

/** @param {string[]} checkpoint @param {string[]} candidate @param {Violation[]} violations */
function compareOrder(checkpoint, candidate, violations) {
  const before = tableOf(checkpoint), after = tableOf(candidate);
  /** @type {string[]} */ const shared = [];
  for (let i = 0; i < checkpoint.length; i++) if (has(after, checkpoint[i])) push(shared, checkpoint[i]);
  for (let i = 0, index = 0; i < candidate.length; i++) {
    const blockId = candidate[i];
    if (!has(before, blockId)) continue;
    if (blockId !== shared[index++]) {
      push(violations, { check: 'reading-order', code: 'changed-order', side: 'candidate', blockId });
    }
  }
}

/** @param {ReturnType<typeof reader>} read @param {Surface} surface @param {unknown} stage1 @param {unknown} stage2 */
function compareSurface(read, surface, stage1, stage2) {
  /** @type {Violation[]} */ const violations = [];
  /** @type {Delta[]} */ const visualDeltas = [];
  const before = readSnapshot(read, stage1, 'checkpoint', violations);
  const after = readSnapshot(read, stage2, 'candidate', violations);
  const checkpoint = before ? before.evidence : null, candidate = after ? after.evidence : null;
  /** @type {string[]} */ const ids = [];
  /** @type {Record<string, true>} */ const met = { __proto__: null };
  for (let k = 0; k < 2; k++) {
    const order = k === 0 ? checkpoint?.readingOrder ?? [] : candidate?.readingOrder ?? [];
    for (let i = 0; i < order.length; i++) {
      if (!has(met, order[i])) {
        put(met, order[i], true);
        push(ids, order[i]);
      }
    }
  }
  /** @param {Read | null} side @param {string} id */
  const blockOf = (side, id) => side && has(side.blocks, id) ? side.blocks[id] : null;
  /** @type {{ id: string, checkpoint: Block | null, candidate: Block | null }[]} */ const blocks = [];
  for (let i = 0; i < ids.length; i++) {
    push(blocks, { id: ids[i], checkpoint: blockOf(before, ids[i]), candidate: blockOf(after, ids[i]) });
  }

  const comparable = checkpoint !== null && candidate !== null;
  if (comparable) {
    compareOrder(checkpoint.readingOrder, candidate.readingOrder, violations);
    compareBindings(checkpoint.bindings, candidate.bindings, violations);
    compareVisual(checkpoint.visual, candidate.visual, visualDeltas);
    for (let i = 0; i < blocks.length; i++) {
      const { id: blockId, checkpoint: left, candidate: right } = blocks[i];
      if (!left || !right) {
        const code = left ? 'missing-block' : 'added-block';
        push(violations, { check: 'block-identity', code, side: 'candidate', blockId });
        continue;
      }
      if (!same(left.prose, right.prose)) {
        push(violations, { check: 'canonical-prose', code: 'changed-prose', side: 'candidate', blockId });
      }
      compareBindings(left.bindings, right.bindings, violations, blockId);
      compareVisual(left.visual, right.visual, visualDeltas, blockId);
    }
  }

  const blocked = violations.length > 0;
  /** @param {Check} check */
  const failed = (check) => {
    for (let i = 0; i < violations.length; i++) if (violations[i].check === check) return true;
    return false;
  };
  /** @type {{ check: string, status: string }[]} */ const approvalChecklist = [];
  for (let i = 0; i < CHECKS.length; i++) {
    const check = CHECKS[i];
    push(approvalChecklist, { check, status: failed(check) ? 'failed' : comparable ? 'passed' : 'blocked' });
  }
  push(approvalChecklist, { check: 'visual-review', status: blocked ? 'blocked' : visualDeltas.length ? 'pending'
    : 'clear' });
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
  // One reader per call: one own data read per surface, an accessor holds no own value, and a stage whose trap
  // throws holds no snapshot. The result is a fresh plain copy, so it shares nothing with the input or itself.
  const read = reader();
  /** @type {ReturnType<typeof compareSurface>[]} */ const comparisons = [];
  let unavailable = false, rollback = false;
  for (let i = 0; i < SURFACES.length; i++) {
    const surface = SURFACES[i];
    const comparison = compareSurface(read, surface, read.entry(checkpoint, surface), read.entry(candidate, surface));
    push(comparisons, comparison);
    if (comparison.decision === 'checkpoint-unavailable') unavailable = true;
    if (comparison.decision === 'rollback-to-stage-1') rollback = true;
  }
  const decision = unavailable ? 'checkpoint-unavailable' : rollback ? 'rollback-to-stage-1' : 'review-stage-2';
  return plain({ decision, comparisons });
}
