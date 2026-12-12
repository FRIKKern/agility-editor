import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';

/** @import {BindingSection, DocSchema, DocValues, FieldBinding} from '../model/binding.js' */
/** @import {SurfaceIdInput, Tier1SurfaceId} from '../model/surface-id.js' */
/** @typedef {{ section: BindingSection, doc: DocValues, schema: DocSchema }} DocState */
/** @typedef {{ blockId: string, slot?: string }} Target */
/** @typedef {{ op: 'bind' | 'rebind', target: Target, binding: FieldBinding } |
 *   { op: 'unbind', target: Target } | { op: 'swap', target: Target, with: Target }} Operation */
/** @typedef {{ target: Target, before: FieldBinding | null, after: FieldBinding | null }} Change */
/** @typedef {{ surface: Tier1SurfaceId, changes: readonly Change[] }} Patch */
/** @typedef {{ surface?: SurfaceIdInput }} Options */

const SLOTS = { title: ['text'], body: ['text', 'rich', 'value'], media: ['media'],
  caption: ['text'], action: ['link'], badge: ['text', 'value'] };
const MODES = ['text', 'rich', 'media', 'link', 'value'];
const KEYS = ['field', 'mode', 'fallback'];
const MEDIA = new Set(['image', 'figure', 'media', 'video', 'audio', 'embed']);
const LINKS = new Set(['action', 'link', 'button']);
function own(object, key) {
  const slot = object == null ? undefined : Object.getOwnPropertyDescriptor(object, key);
  if (slot && Object.hasOwn(slot, 'value')) return slot.value;
}
const named = (value) => typeof value === 'string' && value.trim();

/** @returns {never} */
function refuse(code) { throw Object.assign(new TypeError(code), { code }); }

const plain = (value) => !Array.isArray(value) && isDataRecord(value);
function put(object, key, value) {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
}

// Count own keys before copying list entries so sparse lengths never drive traversal.
/** @param {unknown} value @returns {any} */
function copy(value, parents = new Set()) {
  if (value == null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value)) return value;
  const list = Array.isArray(value);
  if (!(list ? Object.getPrototypeOf(value) === Array.prototype : plain(value))) refuse('binding-data');
  const object = /** @type {object} */ (value);
  if (parents.has(object) || parents.size >= 128) refuse('binding-data');
  const keys = Reflect.ownKeys(object);
  if (list && (keys.length !== own(object, 'length') + 1 || keys.pop() !== 'length')) refuse('binding-data');
  const result = list ? [] : Object.create(Object.getPrototypeOf(object));
  parents.add(object);
  for (const [index, key] of keys.entries()) {
    const item = Object.getOwnPropertyDescriptor(object, key);
    if (typeof key !== 'string' || list && key !== String(index) || !item?.enumerable || !Object.hasOwn(item, 'value'))
      refuse('binding-data');
    put(result, key, copy(item.value, parents));
  }
  parents.delete(object);
  return result;
}
function freeze(value) {
  for (const entry of Object.values(value)) if (entry && typeof entry === 'object') freeze(entry);
  return Object.freeze(value);
}
function record(value) {
  return plain(value) ? value : refuse('binding-data');
}
function location(block, slot) {
  const owner = slot === undefined || Object.hasOwn(block, slot) ? block : own(block, 'slots');
  return { owner, key: slot ?? 'binding' };
}

/** @returns {FieldBinding} */
function attachment(value) {
  const data = record(value), field = own(data, 'field');
  const mode = own(data, 'mode'), fallback = own(data, 'fallback');
  if (!fieldPath(field)) refuse('binding-path');
  if (Object.keys(data).some((key) => !KEYS.includes(key)))
    refuse('binding-data');
  if (fallback !== undefined && typeof fallback !== 'string') refuse('binding-fallback');
  return { field, ...(mode !== undefined && { mode }), ...(fallback !== undefined && { fallback }) };
}
function read(block, slot) {
  const { owner, key } = location(block, slot), value = own(owner, key);
  const binding = slot === undefined ? value : plain(value) ? own(value, 'binding') : undefined;
  return binding === undefined ? null : attachment(binding);
}
function same(a, b) {
  return KEYS.every((key) => own(a, key) === own(b, key));
}
function write(block, slot, binding) {
  const { owner, key } = location(block, slot);
  if (slot === undefined) {
    if (binding) put(block, key, binding);
    else delete block[key];
    return;
  }
  const current = own(owner, key);
  const payload = slot === 'media' ? 'src' : slot === 'action' ? 'href' : 'value';
  const data = plain(current) ? { ...current } : current === undefined ? {} : { [payload]: current };
  delete data.binding;
  if (binding) put(data, 'binding', binding);
  if (!owner) put(block, 'slots', { [key]: data });
  else if (Object.keys(data).length) put(owner, key, data);
  else delete owner[key];
}

function context(docState) {
  const state = record(copy(docState));
  const values = record(own(state, 'doc')), fields = own(record(own(state, 'schema')), 'fields');
  const schema = new Map(), blocks = new Map(), all = [];
  if (!Array.isArray(fields)) refuse('field-schema');
  for (const field of fields) {
    const name = own(record(field), 'name'), type = own(field, 'type');
    if (!fieldPath(name) || !isFieldType(type) || schema.has(name)) refuse('field-schema');
    schema.set(name, { name, type, title: '' });
  }

  function visit(list, items = false) {
    if (!Array.isArray(list)) refuse('binding-target');
    for (const input of list) {
      const block = record(input), id = own(block, 'id'), type = own(block, 'type'), slots = own(block, 'slots');
      if ((!items || id !== undefined) && (!named(id) || blocks.has(id)) ||
        (!items || type !== undefined) && !named(type)) refuse('binding-target');
      if (id !== undefined) blocks.set(id, block);
      all.push(block);
      for (const slot of slots === undefined ? [] : Object.keys(record(slots)))
        if ((slot !== 'items' && !Object.hasOwn(SLOTS, slot)) || Object.hasOwn(block, slot)) refuse('binding-slot');
      const children = own(block, 'blocks'), itemsList = own(location(block, 'items').owner, 'items');
      if (children !== undefined) visit(children);
      if (itemsList !== undefined) visit(itemsList, true);
    }
  }
  visit(own(record(own(state, 'section')), 'blocks'));

  function compatible(block, slot, binding) {
    const field = schema.get(binding.field);
    if (!field) refuse('binding-field');
    const type = own(block, 'type') ?? 'slot';
    const allowed = slot === undefined ? own(BLOCK_CONTRACTS, type)?.bindingModes ?? MODES : SLOTS[slot];
    const declared = own(binding, 'mode');
    const mode = allowed.find((mode) => (declared === undefined || declared === mode) &&
      !bindingFinding({ id: '', type: slot === undefined ? type : 'slot', binding: { field: field.name, mode,
        fallback: own(binding, 'fallback') } }, { type: '', fields: [field] }, 'binding'));
    if (!mode || slot === undefined && type === 'section') refuse('binding-type');
    let value = values;
    for (const key of fieldPath(field.name)) value = value == null ? value : own(record(value), key);
    if (value != null && !acceptsFieldValue(field.type, value)) refuse('binding-value');
    return mode;
  }

  function validate() {
    for (const block of all) {
      const root = read(block, undefined), type = own(block, 'type'), mode = own(root, 'mode');
      const primary = MEDIA.has(type) || mode === 'media' ? 'media' : LINKS.has(type) || mode === 'link' ? 'action'
        : ['heading', 'hero'].includes(type) ? 'title' : type === 'badge' ? 'badge' : 'body';
      if (root) compatible(block, undefined, root);
      for (const slot of Object.keys(SLOTS)) {
        const binding = read(block, slot);
        if (!binding) continue;
        if (root && slot === primary) refuse('binding-slot');
        compatible(block, slot, binding);
      }
    }
  }

  function target(value) {
    const data = record(value), blockId = own(data, 'blockId'), slot = own(data, 'slot');
    if (slot !== undefined && (typeof slot !== 'string' || !Object.hasOwn(SLOTS, slot))) refuse('binding-slot');
    const block = blocks.get(blockId);
    if (!block) refuse('binding-target');
    const target = slot === undefined ? { blockId } : { blockId, slot };
    return { target, block, slot, key: JSON.stringify([blockId, slot]) };
  }
  validate();
  return { state, target, compatible, validate };
}
const surfaceOf = (options) => own(record(copy(options)), 'surface');

/** Plan ordered edits (web by default).
 * @param {DocState} docState @param {readonly Operation[]} ops @param {Options} [options] @returns {Patch}
 */
export function planElementBindPatch(docState, ops, options = {}) {
  const selected = surfaceOf(options), surface = normalizeSurfaceId(selected === undefined ? 'web' : selected);
  const edits = copy(ops);
  if (!Array.isArray(edits) || !edits.length) refuse('binding-op');
  const ctx = context(docState), changes = new Map();
  function pending(value) {
    const at = ctx.target(value);
    if (changes.has(at.key)) return changes.get(at.key);
    const before = read(at.block, at.slot), row = { ...at, before, after: before };
    changes.set(at.key, row);
    return row;
  }
  for (const item of edits) {
    const op = own(record(item), 'op'), at = pending(own(item, 'target'));
    if (op === 'swap') {
      const other = pending(own(item, 'with'));
      if (other === at || !at.after || !other.after) refuse('binding-op');
      [at.after, other.after] = [other.after, at.after];
      for (const row of [at, other]) ctx.compatible(row.block, row.slot, row.after);
    } else if (op === 'unbind' || op === 'bind' || op === 'rebind') {
      if (Boolean(at.after) === (op === 'bind')) refuse('binding-op');
      const next = op === 'unbind' ? null : attachment(own(item, 'binding'));
      if (next) next.mode = ctx.compatible(at.block, at.slot, next);
      at.after = next;
    } else refuse('binding-op');
  }
  const rows = [];
  for (const key of [...changes.keys()].sort()) {
    const { block, slot, target, before, after } = changes.get(key);
    if (same(before, after)) continue;
    write(block, slot, after);
    rows.push({ target, before, after });
  }
  ctx.validate();
  return freeze({ surface, changes: rows });
}
function apply(docState, patch, options = {}) {
  const data = record(copy(patch)), rows = own(data, 'changes');
  if (!Array.isArray(rows)) refuse('binding-patch');
  const surface = normalizeSurfaceId(own(data, 'surface')), expected = surfaceOf(options);
  if (expected !== undefined && normalizeSurfaceId(expected) !== surface) refuse('binding-surface');
  const ctx = context(docState), seen = new Set();
  const changes = rows.map((item) => {
    const at = ctx.target(own(record(item), 'target'));
    const prior = own(item, 'before'), next = own(item, 'after');
    const before = prior === null ? null : attachment(prior), after = next === null ? null : attachment(next);
    if (seen.has(at.key) || !same(before, read(at.block, at.slot))) refuse('binding-stale');
    seen.add(at.key);
    if (!same(before, after)) write(at.block, at.slot, after);
    return { target: at.target, before: after, after: before };
  });
  ctx.validate();
  return { state: ctx.state, inverse: { surface, changes } };
}

/** @template {DocState} T @param {T} docState @param {Patch} patch @param {Options} [options] @returns {T}
 */
export function applyElementBindPatch(docState, patch, options) {
  return freeze(apply(docState, patch, options).state);
}

/** Invert from the original state. @param {DocState} docState @param {Patch} patch @returns {Patch} */
export function invertElementBindPatch(docState, patch) {
  return freeze(apply(docState, patch).inverse);
}
