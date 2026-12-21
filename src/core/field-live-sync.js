// Live Document Field edits: an element edit writes the field and projects it into every block bound to it, as one
// history gesture. Each call reads the state, the edit, its options and the history once, as own data, through
// field-live-sync-read.js: no getter runs, no prototype supplies a block, field or option, and a callable value is
// refused before any trap. Unchanged blocks, the layout, the schema and the document stay the caller's own objects.
import { createStack } from '../history/stack.js';
import { acceptsFieldValue, bindingFinding, fieldPath, projectBlock } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from '../ops/binding.js';
import { OpRefused } from '../ops/place.js';
import {
  blocksOf, descriptorAt, docWith, itemAt, listOf, own, readValue, sameValue, schemaCopy, schemaField, spread,
  valueOf,
} from './field-live-sync-data.js';
import { enumerableKeys, newCall, put, typeError, visit, within } from './field-live-sync-read.js';
import { APPLY, editOptions, restore, withBlocks } from './field-live-sync-undo.js';

/** @typedef {import('../model/binding.js').BindingSection} BindingSection */
/** @template {BindingSection} [S=BindingSection]
 * @typedef {import('../ops/binding.js').BindingState<S>} BindingState */
/** @typedef {import('./field-live-sync-read.js').Call} Call */
/** @typedef {import('./field-live-sync-data.js').FieldCopy} Field */
/** @typedef {ReturnType<typeof createStack>} History */
/** @typedef {Parameters<History['gesture']>[3] & { label?: string, readOnly?: boolean }} EditOptions */
/** @typedef {import('./field-live-sync-undo.js').Slot} Slot */
/** @typedef {import('./field-live-sync-undo.js').BlockChange} BlockChange */
/** @typedef {import('./field-live-sync-undo.js').HistoryOp} HistoryOp */

const apply = Reflect.apply, hasOwn = Object.hasOwn, trim = String.prototype.trim;

/** History for binding state. Pass the full state to undo/redo and read the returned `section` as binding state.
 * @param {{ limit?: number }} [options]
 */
export function createFieldLiveHistory(options = {}) {
  const call = newCall(), limit = within(call, () => own(call, options, 'limit', 0));
  return createStack({
    limit: /** @type {number | undefined} */ (limit),
    apply: (state, op) => {
      if (typeof op?.[APPLY] !== 'function') throw new OpRefused('op', 'history needs a live field edit');
      return op[APPLY](state);
    },
  });
}

/** An element edit writes the Document Field and projects it into every attachment in one gesture.
 * @template {BindingSection} S
 * @param {BindingState<S>} state @param {{ id: string, value: unknown }} edit
 * @param {History} history @param {EditOptions} [options]
 */
export function applyBoundFieldEdit(state, edit, history, options = {}) {
  const call = newCall();
  return within(call, () => {
    const id = own(call, edit, 'id', 0), value = own(call, edit, 'value', 0);
    const { readOnly, label, step } = editOptions(call, options);
    const blocks = blocksOf(call, state);
    let index = -1;
    for (let i = 0; index < 0 && i < blocks.length; i++) if (own(call, itemAt(blocks, i), 'id', 3) === id) index = i;
    const block = index < 0 ? undefined : itemAt(blocks, index);
    if (!block) throw new OpRefused('block', 'the edit needs an existing block');
    if (!own(call, block, 'binding', 3)) throw new OpRefused('binding', 'the block has no binding');
    const { field } = checkedBinding(call, block, state, index, schemaCopy(call, state));
    if (readOnly || field.readOnly || own(call, block, 'readOnly', 3) === true)
      throw new OpRefused('readonly', 'the bound field cannot be edited');

    // Text content keeps its spacing. A URL typed with padding has the same canonical value as the URL alone.
    const normalized = field.type === 'url' && typeof value === 'string' ? apply(trim, value, []) : value;
    checkValue(call, field, normalized);
    const unchanged = sameValue(call, readValue(call, own(call, state, 'doc', 0), field.name), normalized);
    const write = unchanged ? null : applyBindingOp(state, { op: 'set-bound-value', id: /** @type {string} */ (id),
      value: normalized });
    const projected = project(call, write ? own(call, write, 'state', 0) : state, field);
    if (!write && !projected.back.length) return { state, step: null };

    const inverse = write ? own(call, write, 'inverse', 0) : undefined;
    /** @type {HistoryOp} */
    const op = { [APPLY]: () => ({ section: projected.state, inverse: restore(inverse, projected.back) }) };
    const gesture = own(call, history, 'gesture', 0);
    if (typeof gesture !== 'function') return typeError('history.gesture is not a function');
    const done = apply(gesture, history, [state, label, [op], step]);
    const section = /** @type {BindingState<S>} */ (/** @type {unknown} */ (own(call, done, 'section', 0)));
    return { state: section, step: own(call, done, 'step', 0) };
  });
}

/** Project a Document Field already present in the document into its attachments. This is a pure read of the field.
 * @template {BindingSection} S @param {BindingState<S>} state @param {string} name
 */
export function fanOutFieldValue(state, name) {
  if (!fieldPath(name)) throw new OpRefused('binding-path', 'a field needs a safe name');
  const call = newCall();
  return within(call, () => {
    const field = schemaField(call, state, name);
    if (!field) throw new OpRefused('binding-field', 'the binding field is absent from the schema');
    return /** @type {BindingState<S>} */ (project(call, state, field).state);
  });
}

/** Resolve attachments from the document, using each block's fallback when its field has no value.
 * @template {BindingSection} S @param {BindingState<S>} state
 */
export function resolveBoundValues(state) {
  const call = newCall();
  return within(call, () => /** @type {BindingState<S>} */ (project(call, state).state));
}

/** The block's field, and the block as it projects: with the first binding mode its contract allows that fits.
 * bindingFinding and projectBlock are handed copies read here first, the schema's (schemaCopy) and the block's own
 * data with its binding's, so neither reads the caller's objects before they are held to their shape.
 * @param {Call} call @param {unknown} block @param {unknown} state @param {number} index
 * @param {Record<string, unknown>} schema */
function checkedBinding(call, block, state, index, schema) {
  const path = `blocks[${index}].binding`;
  const binding = own(call, block, 'binding', 3), type = own(call, block, 'type', 3);
  const copy = spread(call, block, 3);
  if (binding !== null && typeof binding === 'object') put(copy, 'binding', spread(call, binding, 4));
  const finding = bindingFinding(/** @type {never} */ (copy), /** @type {never} */ (schema), path);
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
  const field = /** @type {Field} */ (schemaField(call, state, own(call, binding, 'field', 4)));
  const contract = typeof type === 'string' && hasOwn(BLOCK_CONTRACTS, type) ? BLOCK_CONTRACTS[type] : undefined;
  if (!contract) return { field, attachment: copy };

  const modes = contract.bindingModes, mode = own(call, binding, 'mode', 4);
  // Some built-in blocks declare slots in their contracts and rely on an explicit mode for projection.
  for (let i = 0; i < modes.length; i++) {
    const candidate = modes[i];
    if (mode !== undefined && candidate !== mode) continue;
    let attachment = copy;
    if (mode !== candidate) {
      const changed = spread(call, binding, 4);
      put(changed, 'mode', candidate);
      attachment = spread(call, block, 3);
      put(attachment, 'binding', changed);
    }
    if (!bindingFinding(/** @type {never} */ (attachment), /** @type {never} */ (schema), path)) {
      return { field, attachment };
    }
  }
  const message = 'the field type and binding mode must fit the block';
  throw new OpRefused('binding-type', message, [{ code: 'binding-type', path, message }]);
}

/** @param {Call} call @param {Field} field @param {unknown} value */
function checkValue(call, field, value) {
  if (!acceptsFieldValue(/** @type {never} */ (field.type), value)) {
    throw new OpRefused('binding-value', 'the value has the wrong field type');
  }
  if (!field.required) return;
  const emptyText = typeof value === 'string' && !apply(trim, value, []);
  const emptyBody = field.type === 'portableDoc'
    && listOf(call, own(call, value, 'blocks', 1), 2, 'blocks').length === 0;
  if (emptyText || emptyBody) throw new OpRefused('binding-required', 'the field requires content');
}

/** @param {Call} call @param {Field} field @param {unknown} state */
function checkStoredValue(call, field, state) {
  const value = readValue(call, own(call, state, 'doc', 0), field.name);
  if (value != null) checkValue(call, field, value);
}

/** @param {Call} call @param {unknown} state @param {Field} [target] */
function project(call, state, target) {
  /** @type {BlockChange[]} */ const back = [];
  /** @type {unknown[]} */ const checked = [];
  if (target) {
    checkStoredValue(call, target, state);
    put(checked, 0, target.name);
  }
  // Frames own placement by id. Their views share this section's blocks and retain their individual arrangements.
  const list = blocksOf(call, state), doc = own(call, state, 'doc', 0);
  /** @type {Record<string, unknown> | undefined} */ let schema;
  /** @type {unknown[]} */ const blocks = [];
  for (let i = 0; i < list.length; i++) {
    const block = itemAt(list, i), binding = own(call, block, 'binding', 3);
    put(blocks, i, block);
    if (binding === undefined || (target && (binding == null ? undefined : own(call, binding, 'field', 4))
      !== target.name)) continue;
    const { field, attachment } = checkedBinding(call, block, state, i, schema ??= schemaCopy(call, state));
    let seen = false;
    for (let j = 0; j < checked.length; j++) seen = seen || checked[j] === field.name;
    if (!seen) {
      checkStoredValue(call, field, state);
      put(checked, checked.length, field.name);
    }
    // projectBlock gets only the value already read and checked for this field, never the caller's document.
    const next = projectBlock(/** @type {never} */ (attachment), /** @type {never} */ (docWith(call, doc, field.name)));
    if (/** @type {unknown} */ (next) === attachment) continue;
    put(next, 'binding', binding);
    const keys = enumerableKeys(/** @type {object} */ (block), /** @type {never} */ (visit(call, block, 3)));
    const added = enumerableKeys(next, /** @type {never} */ (visit(call, next, 3)));
    for (let j = 0; j < added.length; j++) {
      let known = false;
      for (let k = 0; k < keys.length; k++) known = known || keys[k] === added[j];
      if (!known) put(keys, keys.length, added[j]);
    }
    /** @type {Slot[]} */ const slots = [];
    for (let j = 0; j < keys.length; j++) {
      const prior = descriptorAt(call, block, keys[j], 3), after = descriptorAt(call, next, keys[j], 3);
      if (!prior || !after || !sameValue(call, valueOf(prior), valueOf(after), 4)) {
        put(slots, slots.length, [keys[j], prior]);
      }
    }
    if (!slots.length) continue;
    put(back, back.length, { id: own(call, block, 'id', 3), slots });
    put(blocks, i, next);
  }
  const next = back.length ? withBlocks(call, state, blocks) : state;
  return { state: /** @type {BindingState} */ (/** @type {unknown} */ (next)), back };
}

