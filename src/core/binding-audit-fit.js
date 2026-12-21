// What a block can bind and what the audit offers to fix a reference: palette contracts and field types checked on
// the call's copies (binding-audit-read.js) with built-ins taken at load, and every action built by definition.
import { acceptsFieldValue, bindingFinding, fieldPath, isFieldType } from '../model/binding.js';
import { BLOCK_CONTRACTS } from '../model/contracts.js';
import { append, get, has, keys, listed, mapAt, mapHolds, mapPut, newMap, opens, put, sorted }
  from './binding-audit-read.js';
import { fieldAt, hasField, isCopy, readPath, visible } from './binding-audit-walk.js';

/** @typedef {'text' | 'string' | 'portableDoc' | 'image' | 'url' | 'number' | 'boolean'} FieldType */
/** @typedef {import('../model/binding.js').FieldBinding['mode']} Mode */
/** @typedef {{kind: 'bind', candidates: {field: string, mode: Mode}[], field?: string} |
 * {kind: 'create-field', fieldTypes: FieldType[], field?: string} |
 * {kind: 'fix-type', target: 'field' | 'binding' | 'value', fieldTypes: FieldType[]} |
 * {kind: 'add-fallback'} | {kind: 'detach'}} Action */
/** @typedef {import('./binding-audit-read.js').Reader} Reader */
/** @typedef {import('./binding-audit-walk.js').Ref} Ref */
/** @typedef {import('./binding-audit-walk.js').Fields} Fields */

export const MODES = /** @type {const} */ ({ __proto__: null, text: 'text', string: 'text', portableDoc: 'rich',
  image: 'media', url: 'link', number: 'value', boolean: 'value' });
export const TYPES = /** @type {FieldType[]} */ (
  ['text', 'string', 'portableDoc', 'image', 'url', 'number', 'boolean']);
/** Every field type, in a list built here. */
export function allTypes() {
  const out = [];
  for (let i = 0; i < TYPES.length; i++) append(out, TYPES[i]);
  return out;
}
export const SLOTS = { __proto__: null, text: ['heading', 'text', 'content'], rich: ['text', 'content'],
  media: ['src', 'content'], link: ['href', 'content'], value: ['value', 'content'] };
const BLANK_TYPES = ['text', 'string', 'url', 'image'];
// Each palette contract's binding modes, taken at load from the frozen contracts.
const CONTRACT_MODES = newMap(), CONTRACT_TYPES = keys(BLOCK_CONTRACTS);
for (let i = 0; i < CONTRACT_TYPES.length; i++) {
  const modes = get(get(BLOCK_CONTRACTS, CONTRACT_TYPES[i]), 'bindingModes'), copy = [];
  for (let j = 0; j < modes.length; j++) append(copy, modes[j]);
  mapPut(CONTRACT_MODES, CONTRACT_TYPES[i], copy);
}

/** A plain object holding `pairs` (key, value, key, value, ...) in order, defined so no setter runs.
 * @param {...unknown} pairs */
export function data(...pairs) {
  const out = {};
  for (let i = 0; i < pairs.length; i += 2) put(out, /** @type {string} */ (pairs[i]), pairs[i + 1]);
  return out;
}
/** A list built here. @param {...unknown} items */
export function listOf(...items) {
  const out = [];
  for (let i = 0; i < items.length; i++) append(out, items[i]);
  return out;
}
/** @param {readonly unknown[]} list @param {unknown} value */
function includes(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}
/** The mode a field type binds with. @param {unknown} type */
export const modeOf = (type) => typeof type === 'string' && has(MODES, type) ? MODES[type] : undefined;
export const sameType = (a, b) => a === b || (modeOf(a) === 'text' && modeOf(b) === 'text');
const defined = (field) => isFieldType(get(field, 'type')) && typeof get(field, 'title') === 'string';

/** The palette contract's modes for a block type named by a primitive, as a property key names it.
 * @param {unknown} slot */
function contractModes(slot) {
  if (slot !== null && (typeof slot === 'object' || typeof slot === 'symbol')) return undefined;
  return mapAt(CONTRACT_MODES, `${/** @type {string} */ (slot)}`);
}

function fits(block, type, mode = undefined) {
  const slot = get(block, 'type') ?? get(block, 'kind');
  if (mode === undefined) mode = modeOf(type);
  const modes = contractModes(slot);
  const field = { __proto__: null, name: 'f', type, title: '' };
  return (!modes || includes(modes, mode))
    && !bindingFinding(/** @type {never} */ ({ __proto__: null, id: '', type: slot,
      binding: { __proto__: null, field: 'f', mode } }), /** @type {never} */ ({ __proto__: null, type: '',
      fields: listOf(field) }), 'binding');
}

/** @param {Ref} ref */
export const fitsRef = (block, ref, type) => (!ref.primary && ref.mode === undefined) || fits(block, type, ref.mode);

function empty(value, type) {
  const copy = type === 'image' && isCopy(value) ? get(value, 'src') : value;
  const blocks = type === 'portableDoc' && get(value, 'blocks');
  return value == null || (listed(blocks) && !blocks.length)
    || (includes(BLANK_TYPES, type) && typeof copy === 'string' && !visible(copy));
}

/** The field types `block` can bind, each type weighed charged. @param {Reader} reader */
function typesFor(block, reader, mode = undefined, value = undefined, loose = true) {
  const out = [];
  for (let i = 0; i < TYPES.length; i++) {
    reader.charge(1);
    const type = TYPES[i];
    if (fits(block, type, mode) && (loose || value == null || acceptsFieldValue(type, value))) append(out, type);
  }
  return out;
}

/** The schema's names in sorted order, sorted once per schema per call, each comparison charged.
 * @param {Fields} fields @param {Reader} reader */
function names(fields, reader) {
  if (fields.sorted !== null) return fields.sorted;
  const out = [];
  for (let i = 0; i < fields.names.length; i++) append(out, fields.names[i]);
  fields.sorted = sorted(out, reader);
  return fields.sorted;
}

/** The fields `block` can bind; whether it fits is weighed once per field type, as it depends on the type alone.
 * @param {Fields} fields @param {Reader} reader @returns {Action} */
export function picker(block, fields, reader, preferred = undefined) {
  const sortedNames = names(fields, reader), candidates = [], fit = newMap();
  let field;
  for (let i = 0; i < sortedNames.length; i++) {
    reader.charge(1);
    const name = sortedNames[i], def = fieldAt(fields, name);
    if (!defined(def)) continue;
    const type = get(def, 'type');
    if (!mapHolds(fit, type)) mapPut(fit, type, fits(block, type));
    if (!mapAt(fit, type)) continue;
    append(candidates, data('field', name, 'mode', modeOf(get(def, 'type'))));
    if (field === undefined && name === preferred) field = name;
  }
  return /** @type {Action} */ (field ? data('kind', 'bind', 'candidates', candidates, 'field', field)
    : data('kind', 'bind', 'candidates', candidates));
}

/** @param {Ref} ref @param {Fields} fields @param {Reader} reader
 * @param {(code: string, actions: Action[]) => void} report */
export function auditRef(block, ref, doc, fields, reader, report) {
  const { field } = ref;
  const detach = data('kind', 'detach');
  const alternate = (first = undefined) => {
    const out = first === undefined ? [] : listOf(first);
    append(out, picker(block, fields, reader));
    append(out, detach);
    return out;
  };
  if (!fieldPath(field)) return report('binding-path', alternate());
  const def = fieldAt(fields, field), value = readPath(doc, field, reader);
  /** @param {'field' | 'binding' | 'value'} target */
  const fix = (code, target, fieldTypes) => report(code,
    alternate(data('kind', 'fix-type', 'target', target, 'fieldTypes', fieldTypes)));
  if (!hasField(fields, field)) {
    const all = names(fields, reader);
    let renamed, overlap = false;
    for (let i = 0; i < all.length; i++) {
      if (renamed === undefined && get(fieldAt(fields, all[i]), 'key') === field) renamed = all[i];
      overlap = overlap || opens(all[i], `${field}.`) || opens(field, `${all[i]}.`);
    }
    const fieldTypes = typesFor(block, reader, ref.mode, value, false);
    const actions = listOf(picker(block, fields, reader, renamed));
    if (!renamed && !overlap && fieldTypes.length) {
      append(actions, data('kind', 'create-field', 'field', field, 'fieldTypes', fieldTypes));
    }
    append(actions, detach);
    report(renamed || overlap || value !== undefined ? 'stale-schema' : 'missing-schema', actions);
    return;
  }
  const type = get(def, 'type');
  if (!defined(def)) fix('stale-schema', 'field', typesFor(block, reader));
  if (!isFieldType(type)) return;
  if (ref.type !== undefined && !sameType(type, ref.type)) fix('stale-schema', 'binding', listOf(type));
  if (!fitsRef(block, ref, type)) fix('binding-type', 'binding', typesFor(block, reader));
  if (!empty(value, type)) {
    if (!acceptsFieldValue(type, value)) fix('binding-value', 'value', listOf(type));
  } else if (!visible(ref.fallback)) report('binding-empty', listOf(data('kind', 'add-fallback')));
}

