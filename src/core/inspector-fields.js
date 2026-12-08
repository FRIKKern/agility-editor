import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { describeTier1Surface } from '../model/surface-id.js';
import { applyBindingOp } from '../ops/binding.js';
import { applyFieldCreation, planFieldCreation } from '../ops/field-create.js';

/** @import {BindingBlock as Block, FieldSchema as Field} from '../model/binding.js' */
/** @import {BindingState, BindingOp} from '../ops/binding.js' */
/** @import {FieldOptions} from '../ops/field-create.js' */
/** @typedef {BindingState & { readOnly?: boolean }} State */
/** @typedef {{ op: 'bind-field', field: string, fallback?: string } | { op: 'unbind-field' }
 *   | { op: 'new-field', options?: FieldOptions }} Action */

const modes = /** @type {const} */ (['text', 'rich', 'link', 'media', 'value']);

const own = (object, key) => object == null ? undefined : Object.getOwnPropertyDescriptor(object, key)?.value;
const plain = (value) => value !== null && typeof value === 'object'
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const dataRecord = (value) => plain(value) && Reflect.ownKeys(value).every((key) =>
  'value' in Object.getOwnPropertyDescriptor(value, key));
const list = (value) => Array.isArray(value) && Object.getPrototypeOf(value) === Array.prototype;
const dataList = (value) => list(value) && Reflect.ownKeys(value).length === value.length + 1
  && Array.from({ length: value.length }, (_, i) => 'value' in (Object.getOwnPropertyDescriptor(value, i) ?? {}))
    .every(Boolean);
const refused = (reason) => /** @type {const} */ ({ ok: false, reason });

function snapshot(value, seen = new Map()) {
  if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) return value;
  if (!plain(value) && !list(value)) throw invalidContent();
  if (seen.has(value)) return seen.get(value);
  const copy = Array.isArray(value) ? [] : Object.create(Object.getPrototypeOf(value));
  seen.set(value, copy);
  for (const key of Reflect.ownKeys(value)) {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    if (!('value' in slot)) throw invalidContent();
    Object.defineProperty(copy, key, { ...slot, value: snapshot(slot.value, seen) });
  }
  return copy;
}

const invalidContent = () => Object.assign(new TypeError(), { code: 'binding-value' });

/** @template T @param {() => T} run */
function attempt(run) {
  try {
    return run();
  } catch (error) {
    const code = own(error, 'code');
    if (typeof code !== 'string') throw error;
    return refused(code);
  }
}

function select(state, id, blockId) {
  const surface = describeTier1Surface(id);
  const section = own(state, 'section'), schema = own(state, 'schema'), doc = own(state, 'doc');
  const blocks = own(section, 'blocks'), fields = own(schema, 'fields');
  const valid = [state, section, schema].every(dataRecord) && plain(doc)
    && dataList(blocks) && blocks.every(dataRecord)
    && dataList(fields) && fields.every((field) => dataRecord(field) && typeof own(field, 'name') === 'string');
  const matches = valid && typeof blockId === 'string' && blockId.trim()
    ? blocks.filter(({ id }) => id === blockId) : [];
  /** @type {Block | undefined} */
  const block = matches.length === 1 && typeof matches[0].type === 'string' && matches[0].type.trim()
    ? matches[0] : undefined;
  const reason = !valid ? 'field-state' : !block ? (blockId == null ? 'no-selection' : 'stale-selection') : null;
  const readOnly = !!block && ([state, section, block].some((entry) => entry.readOnly === true)
    || block.locked === true || !surface.capabilities.fieldBinding);
  /** @type {Map<string, Field | null>} */
  const byName = new Map();
  for (const field of valid ? fields : []) byName.set(field.name, byName.has(field.name) ? null : field);
  return { state, surface, sectionId: own(section, 'id'), blockId, block, reason, readOnly, byName };
}

/** @param {Block} block @param {Field} field */
function modeFor(block, field) {
  const allowed = block.type === 'section' ? [] : own(BLOCK_CONTRACTS, block.type)?.bindingModes ?? modes;
  return allowed.find((mode) => !bindingFinding({
    id: block.id, type: block.type, binding: { field: field.name, mode },
  }, { type: '', fields: [field] }, 'binding'));
}

function stored(doc, field) {
  const value = fieldPath(field.name).reduce((parent, key) => plain(parent) ? own(parent, key) : undefined, doc);
  if (value == null) return refused('missing-value');
  if (!acceptsFieldValue(field.type, value)) return refused('stale-binding');
  return attempt(() => ({ value: snapshot(value) }));
}

/** @typedef {ReturnType<typeof select>} Selection */
/** @param {Selection} ctx */
function attachment({ block, byName, state }) {
  const binding = own(block, 'binding');
  const name = own(binding, 'field'), mode = own(binding, 'mode'), fallback = own(binding, 'fallback');
  const field = byName.get(name), expected = field && modeFor(block, field);
  const detachable = dataRecord(binding);
  const malformed = !detachable || !fieldPath(name) || (fallback !== undefined && typeof fallback !== 'string');
  const stale = malformed || field === null || (field && (!expected || (mode !== undefined && mode !== expected)));
  const status = binding === undefined ? null : stale ? refused('stale-binding')
    : field ? stored(state.doc, field) : refused('missing-field');
  return { binding, name, mode, field, expected, status, detachable,
    fallback: typeof fallback === 'string' ? fallback : undefined };
}

/** @param {Selection} ctx @param {string} name */
function choice({ block, byName, state }, name) {
  const field = byName.get(name);
  const mode = field && modeFor(block, field);
  if (!mode || name === own(own(block, 'binding'), 'field')) return;
  const value = stored(state.doc, field);
  if ('reason' in value && value.reason !== 'missing-value') return;
  return { name, title: typeof field.title === 'string' ? field.title : name,
    type: field.type, mode, readOnly: own(field, 'readOnly') === true };
}

/** @param {Selection} ctx */
function prepare({ state, block, blockId }, options) {
  if (!dataRecord(options)) return refused('field-options');
  if (block.binding !== undefined) return refused('already-bound');
  if (block.type === 'section') return refused('binding-type');
  return attempt(() => {
    const blocks = state.section.blocks.map((entry) => entry === block ? snapshot(entry) : entry);
    return planFieldCreation({ ...state, section: { ...state.section, blocks } }, blockId, options);
  });
}

/** Inspect one Tier-1 block. A null selection closes the inspector.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId
 */
export function buildInspectorFieldView(state, surfaceId, blockId) {
  const ctx = select(state, surfaceId, blockId);
  const { surface, block, reason, readOnly, byName } = ctx;
  const current = attachment(ctx);
  const warnings = [];
  if (reason && reason !== 'no-selection') warnings.push(reason);
  if (readOnly || own(current.field, 'readOnly') === true) warnings.push('binding-read-only');
  if (current.status && 'reason' in current.status)
    warnings.push(current.status.reason === 'binding-value' ? 'stale-binding' : current.status.reason);
  const candidates = block ? Array.from(byName.keys(), (name) => choice(ctx, name)).filter(Boolean) : [];
  const proposal = editReason(ctx) ? null : prepare(ctx, {});
  const newField = proposal && 'field' in proposal ? proposal : null;
  const creationReason = editReason(ctx, true) ?? (proposal && 'reason' in proposal ? proposal.reason : null);
  return {
    surface: surface.id, blockId: block?.id ?? null, readOnly, warnings, candidates,
    binding: current.binding === undefined ? null : {
      field: typeof current.name === 'string' ? current.name : null,
      value: current.status && 'value' in current.status ? current.status.value : current.fallback,
    },
    canBind: !readOnly && candidates.length > 0,
    canUnbind: !readOnly && current.detachable,
    inlineCreation: { label: '+ New field', enabled: creationReason === null, reason: creationReason,
      field: newField?.field ?? null, initialValue: newField?.initialValue },
  };
}

/** @param {Selection} ctx */
function editReason({ reason, readOnly, surface }, inline = false) {
  return reason ?? (readOnly ? 'read-only' : inline && !surface.capabilities.inlineNewField
    ? 'inline-field-unavailable' : null);
}

/** @param {Selection} ctx @param {State} state @param {(current: State) => State} revert */
function applied(ctx, state, revert) {
  const expected = state.section.blocks.find(({ id }) => id === ctx.blockId);
  return /** @type {const} */ ({ ok: true, state, inverse(current = state) {
    const latest = select(current, ctx.surface.id, ctx.blockId);
    if (latest.block !== expected || latest.sectionId !== ctx.sectionId) return refused('stale');
    if (latest.readOnly) return refused('read-only');
    return attempt(() => /** @type {const} */ ({ ok: true, state: revert(current) }));
  } });
}

/** Preview a field and apply its creation to the latest immutable snapshot.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId @param {FieldOptions} [options]
 */
export function planInlineFieldCreation(state, surfaceId, blockId, options = {}) {
  const ctx = select(state, surfaceId, blockId);
  const reason = editReason(ctx, true);
  if (reason) return refused(reason);
  const plan = prepare(ctx, options);
  if ('reason' in plan) return plan;
  return /** @type {const} */ ({ ok: true, surface: ctx.surface.id, field: plan.field, binding: plan.binding,
    initialValue: plan.initialValue, apply(current = state) {
      const latest = select(current, ctx.surface.id, blockId);
      const reason = editReason(latest);
      if (reason) return refused(reason);
      return attempt(() => {
        const result = applyFieldCreation(current, plan);
        return applied(latest, result.state, (next) => applyFieldCreation(next, result.inverse).state);
      });
    },
  });
}

/** Return the next state and an inverse for the same block.
 * @param {State} state @param {unknown} surfaceId @param {string | null} blockId @param {Action} action
 */
export function applyInspectorFieldAction(state, surfaceId, blockId, action) {
  const ctx = select(state, surfaceId, blockId);
  const reason = editReason(ctx);
  if (reason) return refused(reason);
  if (!dataRecord(action)) return refused('action');
  if (action.op === 'new-field') {
    const plan = planInlineFieldCreation(state, ctx.surface.id, blockId, action.options);
    return 'apply' in plan ? plan.apply(state) : plan;
  }
  /** @type {BindingOp[]} */ const forward = [];
  let doc = state.doc;
  if (action.op === 'bind-field') {
    const field = choice(ctx, action.field);
    if (!field) return refused('binding-field');
    forward.push({ op: action.op, id: blockId, field: field.name, mode: field.mode, fallback: action.fallback });
  } else if (action.op === 'unbind-field') {
    const current = attachment(ctx);
    if (!current.detachable) return refused('binding');
    if (current.status && 'reason' in current.status) doc = {};
    if (current.expected && current.mode !== current.expected)
      forward.push({ op: 'bind-field', id: blockId, field: current.name, mode: current.expected,
        fallback: current.fallback });
    forward.push({ op: action.op, id: blockId });
  } else return refused('action');
  return attempt(() => {
    let next = doc === state.doc ? state : { ...state, doc };
    /** @type {ReturnType<typeof applyBindingOp>['inverse'][]} */ const inverse = [];
    for (const op of forward) {
      const result = applyBindingOp(next, op);
      next = result.state;
      inverse.unshift(result.inverse);
    }
    return applied(ctx, { ...next, doc: state.doc }, (latest) =>
      inverse.reduce((current, op) => applyBindingOp(current, op).state, latest));
  });
}
