// The field inspector: what a Tier-1 block's binding shows, and the bind, detach and new-field gestures with their
// undo. Each call reads its state, action and options once, as own data, through one reader of its own
// (inspector-fields-read.js); the selection is read in inspector-fields-select.js.
import { applyBindingOp } from '../ops/binding.js';
import { applyFieldCreation } from '../ops/field-create.js';
import { MISSING, append, hasData, ownSlot, ownValue } from './inspector-fields-data.js';
import { inspectorReader } from './inspector-fields-read.js';
import { attachment, attempt, choice, editReason, planFor, prepare, refused, select, withSlot }
  from './inspector-fields-select.js';

/** @import {FieldSchema as Field} from '../model/binding.js' */
/** @import {BindingState, BindingOp} from '../ops/binding.js' */
/** @import {FieldOptions} from '../ops/field-create.js' */
/** @import {Reader} from './inspector-fields-read.js' */
/** @typedef {import('./inspector-fields-select.js').State} State */
/** @import {Refusal, Selection} from './inspector-fields-select.js' */
/** @typedef {{ readonly ok: true, readonly reason?: undefined, readonly state: State }} Done */
/** @typedef {Done & { inverse(current?: State): Refusal | Done }} Applied */
/** @typedef {{ readonly ok: true, readonly reason?: undefined, readonly surface: string, readonly field: Field,
 *   readonly binding: unknown, readonly initialValue: unknown, apply(current?: State): Refusal | Applied }} Plan */
/** @typedef {{ op: 'bind-field', field: string, fallback?: string } | { op: 'unbind-field' }
 *   | { op: 'new-field', options?: FieldOptions }} Action */

/** A call past its budget refuses as an unreadable state does, never with the half it read.
 * @template T @param {Reader} r @param {T} result @returns {T | Refusal} */
const settle = (r, result) => r.spent() ? refused('field-state') : result;

/** Inspect one Tier-1 block. A null selection closes the inspector.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId
 */
export function buildInspectorFieldView(state, surfaceId, blockId) {
  const r = inspectorReader(), view = viewWith(r, state, surfaceId, blockId);
  // Past the budget every read is unreadable, so a second pass is the view of an unreadable state: field-state.
  return r.spent() ? viewWith(r, state, surfaceId, blockId) : view;
}

/** @param {Reader} r @param {State} state @param {unknown} surfaceId @param {string | null} blockId */
function viewWith(r, state, surfaceId, blockId) {
  const ctx = select(r, state, surfaceId, blockId);
  const { surface, block, reason, readOnly, names } = ctx;
  const current = attachment(ctx), status = current.status;
  /** @type {string[]} */ const warnings = [];
  if (reason && reason !== 'no-selection') append(warnings, reason);
  if (readOnly || r.own(current.field, 'readOnly') === true) append(warnings, 'binding-read-only');
  const why = ownSlot(status, 'reason');
  if (why !== MISSING) append(warnings, why === 'binding-value' ? 'stale-binding' : why);
  /** @type {NonNullable<ReturnType<typeof choice>>[]} */ const candidates = [];
  for (let i = 0; block && i < names.length; i++) {
    const option = choice(ctx, names[i]);
    if (option) append(candidates, option);
  }
  const proposal = editReason(ctx) ? null : prepare(ctx, {});
  const field = ownSlot(proposal, 'field'), refusal = ownSlot(proposal, 'reason'), stored = ownSlot(status, 'value');
  const newField = field !== MISSING ? proposal : null;
  const creationReason = editReason(ctx, true) ?? (refusal !== MISSING ? /** @type {string} */ (refusal) : null);
  return {
    surface: /** @type {string} */ (ownValue(surface, 'id')), blockId: block ? r.own(block, 'id') ?? null : null,
    readOnly, warnings, candidates,
    binding: current.binding === undefined ? null : {
      field: typeof current.name === 'string' ? current.name : null,
      value: stored !== MISSING ? stored : current.fallback,
    },
    canBind: !readOnly && candidates.length > 0,
    canUnbind: !readOnly && current.detachable,
    inlineCreation: { label: '+ New field', enabled: creationReason === null, reason: creationReason,
      field: /** @type {Field | null} */ (newField ? field ?? null : null),
      initialValue: newField ? ownValue(newField, 'initialValue') : undefined },
  };
}

/** @param {Reader} r @param {Selection} ctx @param {State} state
 * @param {(r: Reader, current: State) => State} revert @returns {Applied} */
function applied(r, ctx, state, revert) {
  const blocks = r.own(r.own(state, 'section'), 'blocks'), count = r.dataList(blocks);
  let expected;
  for (let i = 0; expected === undefined && i < count; i++)
    if (r.own(r.own(blocks, i), 'id') === ctx.blockId) expected = r.own(blocks, i);
  const surfaceId = ownValue(ctx.surface, 'id');
  return /** @type {const} */ ({ ok: true, state, inverse(current = state) {
    const later = inspectorReader(), latest = select(later, current, surfaceId, ctx.blockId);
    if (latest.block !== expected || latest.sectionId !== ctx.sectionId) return refused('stale');
    if (latest.readOnly) return refused('read-only');
    return settle(later, attempt(() => /** @type {const} */ ({ ok: true, state: revert(later, current) })));
  } });
}

/** @param {Reader} r @param {State} current @param {unknown} surfaceId @param {unknown} blockId @param {object} plan
 * @returns {Refusal | Applied} */
function applyPlan(r, current, surfaceId, blockId, plan) {
  const latest = select(r, current, surfaceId, blockId);
  const reason = editReason(latest);
  if (reason) return refused(reason);
  return attempt(() => {
    const result = applyFieldCreation(current, /** @type {never} */ (plan));
    const back = /** @type {never} */ (ownValue(result, 'inverse'));
    return applied(r, latest, /** @type {State} */ (ownValue(result, 'state')),
      (_, next) => /** @type {State} */ (ownValue(applyFieldCreation(next, back), 'state')));
  });
}

/** Preview a field and apply its creation to the latest immutable snapshot.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId @param {FieldOptions} [options]
 * @returns {Refusal | Plan}
 */
export function planInlineFieldCreation(state, surfaceId, blockId, options = {}) {
  const r = inspectorReader();
  return settle(r, planWith(r, state, surfaceId, blockId, options));
}

/** @param {Reader} r @param {State} state @param {unknown} surfaceId @param {string | null} blockId
 * @param {unknown} options @returns {Refusal | Plan} */
function planWith(r, state, surfaceId, blockId, options) {
  const ctx = select(r, state, surfaceId, blockId), plan = planFor(ctx, options);
  if (hasData(plan, 'reason')) return /** @type {Refusal} */ (plan);
  const surface = ownValue(ctx.surface, 'id');
  return ({ ok: true, surface: /** @type {string} */ (surface),
    field: /** @type {Field} */ (ownValue(plan, 'field')), binding: ownValue(plan, 'binding'),
    initialValue: ownValue(plan, 'initialValue'),
    apply(current = state) {
      const later = inspectorReader();
      return settle(later, applyPlan(later, current, surface, blockId, plan));
    } });
}

/** Return the next state and an inverse for the same block.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId @param {Action} action
 * @returns {Refusal | Applied}
 */
export function applyInspectorFieldAction(state, surfaceId, blockId, action) {
  const r = inspectorReader();
  return settle(r, actionWith(r, state, surfaceId, blockId, action));
}

/** @param {Reader} r @param {State} state @param {unknown} surfaceId @param {string | null} blockId
 * @param {unknown} action @returns {Refusal | Applied} */
function actionWith(r, state, surfaceId, blockId, action) {
  const ctx = select(r, state, surfaceId, blockId);
  const reason = editReason(ctx);
  if (reason) return refused(reason);
  if (!r.dataRecord(action)) return refused('action');
  const op = r.own(action, 'op');
  if (op === 'new-field') {
    const options = r.own(action, 'options'), plan = planFor(ctx, options === undefined ? {} : options);
    if (hasData(plan, 'reason')) return /** @type {Refusal} */ (plan);
    return applyPlan(r, state, ownValue(ctx.surface, 'id'), blockId, plan);
  }
  /** @type {BindingOp[]} */ const forward = [];
  const before = r.own(state, 'doc');
  let doc = before;
  if (op === 'bind-field') {
    const field = choice(ctx, r.own(action, 'field'));
    if (!field) return refused('binding-field');
    append(forward, { op, id: blockId, field: field.name, mode: field.mode, fallback: r.own(action, 'fallback') });
  } else if (op === 'unbind-field') {
    const current = attachment(ctx);
    if (!current.detachable) return refused('binding');
    if (hasData(current.status, 'reason')) doc = {};
    if (current.expected && current.mode !== current.expected)
      append(forward, { op: 'bind-field', id: blockId, field: current.name, mode: current.expected,
        fallback: current.fallback });
    append(forward, { op, id: blockId });
  } else return refused('action');
  return attempt(() => {
    let next = doc === before ? state : withSlot(r, state, 'doc', doc);
    /** @type {unknown[]} */ const inverse = [];
    for (let i = 0; i < forward.length; i++) {
      const result = applyBindingOp(next, forward[i]);
      next = /** @type {State} */ (ownValue(result, 'state'));
      append(inverse, ownValue(result, 'inverse'));
    }
    return applied(r, ctx, withSlot(r, next, 'doc', before), (_, latest) => {
      let current = latest;
      for (let i = inverse.length - 1; i >= 0; i--)
        current = /** @type {State} */ (ownValue(applyBindingOp(current, /** @type {never} */ (inverse[i])), 'state'));
      return current;
    });
  });
}
