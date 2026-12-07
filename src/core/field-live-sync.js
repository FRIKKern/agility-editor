import { createStack } from '../history/stack.js';
import { acceptsFieldValue, bindingFinding, fieldPath, isRecord, projectBlock } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { applyBindingOp } from '../ops/binding.js';
import { OpRefused } from '../ops/place.js';

/** @typedef {import('../model/binding.js').BindingSection} BindingSection */
/** @typedef {import('../model/binding.js').BindingBlock} BindingBlock */
/** @typedef {import('../model/binding.js').FieldBinding['mode']} BindingMode */
/** @typedef {import('../model/binding.js').DocValues} DocValues */
/** @typedef {import('../model/binding.js').FieldSchema & { readOnly?: boolean }} LiveField */
/** @template {BindingSection} [S=BindingSection] @typedef {import('../ops/binding.js').BindingState<S>} BindingState */
/** @typedef {ReturnType<typeof createStack>} History */
/** @typedef {Parameters<History['gesture']>[3] & { label?: string, readOnly?: boolean }} EditOptions */
/** @typedef {[key: string, descriptor: PropertyDescriptor | undefined]} Slot */
/** @typedef {{ id: string, slots: Slot[] }} BlockChange */
/** @typedef {{ section: BindingState, inverse: HistoryOp }} HistoryResult */
/** @typedef {{ [APPLY]: (state: BindingState) => HistoryResult }} HistoryOp */
/** @typedef {ReturnType<typeof applyBindingOp>['inverse']} DocInverse */

const APPLY = Symbol('field live sync');

/** History for binding state. Pass the full state to undo/redo and read the returned `section` as binding state.
 * @param {{ limit?: number }} [options]
 */
export function createFieldLiveHistory({ limit } = {}) {
  return createStack({
    limit,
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
export function applyBoundFieldEdit(state, { id, value }, history, options = {}) {
  const { readOnly, label = 'Edited a field', ...step } = options;
  const index = state.section.blocks.findIndex((block) => block.id === id);
  const block = state.section.blocks[index];
  if (!block) throw new OpRefused('block', 'the edit needs an existing block');
  if (!block.binding) throw new OpRefused('binding', 'the block has no binding');
  const { field } = checkedBinding(block, state, index);
  if (readOnly || field.readOnly || block.readOnly === true)
    throw new OpRefused('readonly', 'the bound field cannot be edited');

  // Text content keeps its spacing. A URL typed with padding has the same canonical value as the URL alone.
  const normalized = field.type === 'url' && typeof value === 'string' ? value.trim() : value;
  checkValue(field, normalized);
  const unchanged = sameValue(readValue(state.doc, field.name), normalized);
  const write = unchanged ? null : applyBindingOp(state, { op: 'set-bound-value', id, value: normalized });
  const projected = project(write?.state ?? state, field);
  if (!write && !projected.back.length) return { state, step: null };

  /** @type {HistoryOp} */
  const op = { [APPLY]: () => ({ section: projected.state, inverse: restore(write?.inverse, projected.back) }) };
  const done = history.gesture(state, label, [op], step);
  return { state: /** @type {BindingState<S>} */ (done.section), step: done.step };
}

/** Project a Document Field already present in the document into its attachments. This is a pure read of the field.
 * @template {BindingSection} S @param {BindingState<S>} state @param {string} name
 */
export function fanOutFieldValue(state, name) {
  if (!fieldPath(name)) throw new OpRefused('binding-path', 'a field needs a safe name');
  const field = state.schema.fields.find((entry) => entry.name === name);
  if (!field) throw new OpRefused('binding-field', 'the binding field is absent from the schema');
  return project(state, field).state;
}

/** Resolve attachments from the document, using each block's fallback when its field has no value.
 * @template {BindingSection} S @param {BindingState<S>} state
 */
export function resolveBoundValues(state) {
  return project(state).state;
}

/** @param {BindingBlock} block @param {BindingState} state @param {number} index */
function checkedBinding(block, state, index) {
  const path = `blocks[${index}].binding`;
  const finding = bindingFinding(block, state.schema, path);
  if (finding) throw new OpRefused(finding.code, finding.message, [finding]);
  const field = /** @type {LiveField} */ (state.schema.fields.find(({ name }) => name === block.binding.field));
  const contract = Object.hasOwn(BLOCK_CONTRACTS, block.type) ? BLOCK_CONTRACTS[block.type] : undefined;
  if (!contract) return { field, attachment: block };

  const modes = /** @type {readonly BindingMode[]} */ (contract.bindingModes);
  const { mode } = block.binding;
  // Some built-in blocks declare slots in their contracts and rely on an explicit mode for projection.
  const candidates = mode === undefined ? modes : modes.filter((allowed) => allowed === mode);
  for (const candidate of candidates) {
    const attachment = mode === candidate ? block : { ...block, binding: { ...block.binding, mode: candidate } };
    if (!bindingFinding(attachment, state.schema, path)) return { field, attachment };
  }
  const message = 'the field type and binding mode must fit the block';
  throw new OpRefused('binding-type', message, [{ code: 'binding-type', path, message }]);
}

/** @param {DocValues} doc @param {string} name */
function readValue(doc, name) {
  let value = /** @type {unknown} */ (doc);
  for (const key of fieldPath(name)) {
    value = isRecord(value) ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
  }
  return value;
}

/** @param {LiveField} field @param {unknown} value */
function checkValue(field, value) {
  if (!acceptsFieldValue(field.type, value)) throw new OpRefused('binding-value', 'the value has the wrong field type');
  if (!field.required) return;
  const emptyText = typeof value === 'string' && !value.trim();
  const emptyBody = field.type === 'portableDoc' && Object.getOwnPropertyDescriptor(value, 'blocks').value.length === 0;
  if (emptyText || emptyBody) throw new OpRefused('binding-required', 'the field requires content');
}

/** Compare field data without relying on property order or running field getters.
 * @param {unknown} a @param {unknown} b @param {WeakMap<object, object>} [seen]
 */
function sameValue(a, b, seen = new WeakMap()) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
  } else if (Array.isArray(b) || ![null, Object.prototype].includes(Object.getPrototypeOf(a))
    || ![null, Object.prototype].includes(Object.getPrototypeOf(b))) return false;
  if (seen.has(a)) return seen.get(a) === b;
  seen.set(a, b);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => {
    const first = Object.getOwnPropertyDescriptor(a, key);
    const second = Object.getOwnPropertyDescriptor(b, key);
    return second?.enumerable && Object.hasOwn(first, 'value') && Object.hasOwn(second, 'value')
      && sameValue(first.value, second.value, seen);
  });
}

/** @param {LiveField} field @param {DocValues} doc */
function checkStoredValue(field, doc) {
  const value = readValue(doc, field.name);
  if (value != null) checkValue(field, value);
}

/** @template {BindingSection} S @param {BindingState<S>} state @param {LiveField} [target] */
function project(state, target) {
  /** @type {BlockChange[]} */ const back = [];
  const checked = new Set();
  if (target) {
    checkStoredValue(target, state.doc);
    checked.add(target.name);
  }
  // Frames own placement by id. Their views share this section's blocks and retain their individual arrangements.
  const blocks = state.section.blocks.map((block, index) => {
    if (block.binding === undefined || (target && block.binding?.field !== target.name)) return block;
    const { field, attachment } = checkedBinding(block, state, index);
    if (!checked.has(field.name)) {
      checkStoredValue(field, state.doc);
      checked.add(field.name);
    }
    const next = projectBlock(attachment, state.doc);
    if (next === attachment) return block;
    next.binding = block.binding;
    const keys = new Set([...Object.keys(block), ...Object.keys(next)]);
    /** @type {Slot[]} */ const slots = [];
    for (const key of keys) {
      const prior = Object.getOwnPropertyDescriptor(block, key);
      const after = Object.getOwnPropertyDescriptor(next, key);
      if (!prior || !after || !sameValue(prior.value, after.value)) slots.push([key, prior]);
    }
    if (!slots.length) return block;
    back.push({ id: block.id, slots });
    return next;
  });
  return { state: back.length ? { ...state, section: { ...state.section, blocks } } : state, back };
}

/** Replays only the field and block slots changed by this gesture.
 * @param {DocInverse | undefined} value @param {BlockChange[]} changes @returns {HistoryOp}
 */
function restore(value, changes) {
  return { [APPLY]: (state) => {
    const doc = value && applyBindingOp(state, value);
    /** @type {BlockChange[]} */ const back = [];
    const byId = new Map(changes.map((change) => [change.id, change.slots]));
    const blocks = state.section.blocks.map((block) => {
      const slots = byId.get(block.id);
      if (!slots) return block;
      const descriptors = Object.getOwnPropertyDescriptors(block);
      /** @type {Slot[]} */ const reverse = [];
      for (const [key, entry] of slots) {
        reverse.push([key, Object.getOwnPropertyDescriptor(block, key)]);
        if (entry) Object.defineProperty(descriptors, key, { value: entry, enumerable: true, configurable: true });
        else delete descriptors[key];
      }
      back.push({ id: block.id, slots: reverse });
      return Object.create(Object.getPrototypeOf(block), descriptors);
    });
    if (back.length !== changes.length) throw new OpRefused('block', 'history needs the original bound blocks');
    const section = changes.length ? { ...state.section, blocks } : state.section;
    return { section: { ...state, doc: doc?.state.doc ?? state.doc, section }, inverse: restore(doc?.inverse, back) };
  } };
}
