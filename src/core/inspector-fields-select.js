// What the field inspector knows of the selected block: the state's shape, its field names, the attached binding,
// the bindable fields and the inline field plan, each read through the call's one reader (inspector-fields-read.js).
import { acceptsFieldValue, bindingFinding, fieldPath } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { describeTier1Surface } from '../model/surface-id.js';
import { planFieldCreation } from '../ops/field-create.js';
import { MISSING, append, hasData, ownSlot, ownValue, put } from './inspector-fields-data.js';

/** @import {BindingBlock as Block, FieldSchema as Field} from '../model/binding.js' */
/** @import {FieldOptions} from '../ops/field-create.js' */
/** @import {Reader} from './inspector-fields-read.js' */
/** @import {BindingState} from '../ops/binding.js' */
/** @typedef {BindingState & { readOnly?: boolean }} State */

const create = Object.create, freeze = Object.freeze, apply = Reflect.apply;
const trimText = String.prototype.trim;
/** @param {string} text */
const trim = (text) => apply(trimText, text, []);
const modes = freeze(['text', 'rich', 'link', 'media', 'value']);
const NO_MODES = freeze([]);
/** @typedef {{ readonly ok: false, readonly reason: string }} Refusal */
/** @param {string} reason @returns {Refusal} */
export const refused = (reason) => ({ ok: false, reason });

/** @template T @param {() => T} run */
export function attempt(run) {
  try {
    return run();
  } catch (error) {
    const code = ownValue(error, 'code');
    if (typeof code !== 'string') throw error;
    return refused(code);
  }
}

/** @param {Reader} r @param {unknown} state @param {unknown} id @param {unknown} blockId */
export function select(r, state, id, blockId) {
  const surface = describeTier1Surface(id);
  const section = r.own(state, 'section'), schema = r.own(state, 'schema'), doc = r.own(state, 'doc');
  const blocks = r.own(section, 'blocks'), fields = r.own(schema, 'fields');
  let valid = r.dataRecord(state) && r.dataRecord(section) && r.dataRecord(schema) && r.plain(doc);
  const blockCount = valid ? r.dataList(blocks) : -1;
  valid = blockCount >= 0;
  for (let i = 0; valid && i < blockCount; i++) valid = r.dataRecord(r.own(blocks, i));
  const fieldCount = valid ? r.dataList(fields) : -1;
  valid = fieldCount >= 0;
  for (let i = 0; valid && i < fieldCount; i++) {
    const field = r.own(fields, i);
    valid = r.dataRecord(field) && typeof r.own(field, 'name') === 'string';
  }
  const matches = [];
  if (valid && typeof blockId === 'string' && trim(blockId))
    for (let i = 0; i < blockCount; i++) {
      const entry = r.own(blocks, i);
      if (r.own(entry, 'id') === blockId) append(matches, entry);
    }
  const first = matches.length === 1 ? matches[0] : undefined, type = r.own(first, 'type');
  /** @type {Block | undefined} */
  const block = first !== undefined && typeof type === 'string' && trim(type) ? first : undefined;
  const reason = !valid ? 'field-state' : !block ? (blockId == null ? 'no-selection' : 'stale-selection') : null;
  const readOnly = !!block && (r.own(state, 'readOnly') === true || r.own(section, 'readOnly') === true
    || r.own(block, 'readOnly') === true || r.own(block, 'locked') === true
    || !ownValue(ownValue(surface, 'capabilities'), 'fieldBinding'));
  // A field named twice is no field; `names` keeps the first-seen order main's Map kept.
  /** @type {Record<string, Field | null>} */ const byName = create(null);
  /** @type {string[]} */ const names = [];
  for (let i = 0; valid && i < fieldCount; i++) {
    const field = r.own(fields, i), name = /** @type {string} */ (r.own(field, 'name'));
    if (hasData(byName, name)) put(byName, name, null);
    else { put(byName, name, field); append(names, name); }
  }
  return { r, state, surface, sectionId: r.own(section, 'id'), blockId, block, reason, readOnly, byName, names };
}

/** @typedef {ReturnType<typeof select>} Selection */
/** @param {Selection} ctx @param {unknown} name @returns {Field | null | undefined} */
const lookup = (ctx, name) => typeof name === 'string' && hasData(ctx.byName, name)
  ? ctx.byName[name] : undefined;

/** @param {Reader} r @param {Block} block @param {Field} field */
function modeFor(r, block, field) {
  const type = r.own(block, 'type');
  const allowed = type === 'section' ? NO_MODES
    : ownValue(ownValue(BLOCK_CONTRACTS, /** @type {string} */ (type)), 'bindingModes') ?? modes;
  const count = ownValue(allowed, 'length');
  for (let i = 0; typeof count === 'number' && i < count; i++) {
    const mode = ownValue(allowed, i);
    const probe = /** @type {Block} */ (/** @type {unknown} */ ({
      id: r.own(block, 'id'), type, binding: { field: r.own(field, 'name'), mode } }));
    /** @type {unknown} */ let copy;
    try { copy = r.shallow(field); } catch { return; }
    const schema = /** @type {import('../model/binding.js').DocSchema} */ (/** @type {unknown} */ ({
      type: '', fields: [copy] }));
    if (!bindingFinding(probe, schema, 'binding')) return /** @type {string} */ (mode);
  }
}

/** @param {Reader} r @param {unknown} doc @param {Field} field */
function stored(r, doc, field) {
  const path = fieldPath(r.own(field, 'name'));
  const steps = ownValue(path, 'length');
  let value = typeof steps === 'number' ? doc : undefined;
  for (let i = 0; typeof steps === 'number' && i < steps; i++)
    value = r.plain(value) ? r.own(value, /** @type {string} */ (ownValue(path, i))) : undefined;
  if (value == null) return refused('missing-value');
  /** @type {unknown} */ let copy;
  try {
    copy = r.snapshot(value);
  } catch {
    // An accessor or a planted prototype below the stored value: main refused it as binding-value, which every
    // caller reads as stale-binding.
    return refused('binding-value');
  }
  if (!acceptsFieldValue(/** @type {Field['type']} */ (r.own(field, 'type')), copy)) return refused('stale-binding');
  return { value: copy };
}

/** @param {Selection} ctx */
export function attachment(ctx) {
  const { r, block, state } = ctx;
  const binding = r.own(block, 'binding');
  const name = r.own(binding, 'field'), mode = r.own(binding, 'mode'), fallback = r.own(binding, 'fallback');
  const field = lookup(ctx, name), expected = field && modeFor(r, block, field);
  const detachable = r.dataRecord(binding);
  const malformed = !detachable || !fieldPath(name) || (fallback !== undefined && typeof fallback !== 'string');
  const stale = malformed || field === null || (field && (!expected || (mode !== undefined && mode !== expected)));
  const status = binding === undefined ? null : stale ? refused('stale-binding')
    : field ? stored(r, r.own(state, 'doc'), field) : refused('missing-field');
  return { binding, name, mode, field, expected, status, detachable,
    fallback: typeof fallback === 'string' ? fallback : undefined };
}

/** @param {Selection} ctx @param {unknown} name */
export function choice(ctx, name) {
  const { r, block, state } = ctx;
  const field = lookup(ctx, name);
  const mode = field && modeFor(r, block, field);
  if (!mode || name === r.own(r.own(block, 'binding'), 'field')) return;
  const value = stored(r, r.own(state, 'doc'), field);
  const why = ownSlot(value, 'reason');
  if (why !== MISSING && why !== 'missing-value') return;
  const title = r.own(field, 'title');
  return { name: /** @type {string} */ (name), title: typeof title === 'string' ? title : /** @type {string} */ (name),
    type: r.own(field, 'type'), mode, readOnly: r.own(field, 'readOnly') === true };
}

/** The state with `key` set to `value`, as `{ ...state, [key]: value }`. @param {Reader} r @param {unknown} state
 * @param {string} key @param {unknown} value @returns {State} */
export function withSlot(r, state, key, value) {
  const next = r.spread(state);
  put(next, key, value);
  return /** @type {State} */ (/** @type {unknown} */ (next));
}

/** @param {Selection} ctx @param {unknown} options */
export function prepare({ r, state, block, blockId }, options) {
  if (!r.dataRecord(options)) return refused('field-options');
  if (r.own(block, 'binding') !== undefined) return refused('already-bound');
  if (r.own(block, 'type') === 'section') return refused('binding-type');
  return attempt(() => {
    const section = r.own(state, 'section'), list = r.own(section, 'blocks'), count = r.dataList(list);
    /** @type {unknown[]} */ const blocks = [];
    for (let i = 0; i < count; i++) {
      const entry = r.own(list, i);
      append(blocks, entry === block ? r.snapshot(entry) : entry);
    }
    const next = withSlot(r, state, 'section', withSlot(r, section, 'blocks', blocks));
    return planFieldCreation(next, /** @type {string} */ (blockId), /** @type {FieldOptions} */ (r.shallow(options)));
  });
}

/** @param {Selection} ctx */
export function editReason({ reason, readOnly, surface }, inline = false) {
  return reason ?? (readOnly ? 'read-only'
    : inline && !ownValue(ownValue(surface, 'capabilities'), 'inlineNewField') ? 'inline-field-unavailable' : null);
}

/** The delegate's plan for the selected block, or why there is none. @param {Selection} ctx
 * @param {unknown} options */
export function planFor(ctx, options) {
  const reason = editReason(ctx, true);
  return reason ? refused(reason) : prepare(ctx, options);
}

