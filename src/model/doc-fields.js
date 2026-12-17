// The standalone draft's document field list: the fields a page's blocks may bind to, saved with the draft beside its
// section. A list read back is cleaned the same way on every side. A safe binding path missing from the list
// brings its field back, titled by its name, so the author can still see, re-pick or rename it.
// Lists, fields, sections, blocks and bindings are read as own data, once (./own-data.js): no getter, inherited key,
// hole or trap supplies a field, and none throws. Builtins are taken at load and results are defined, so no Array,
// String, Set or Map member a page replaces decides what is listed.
import { bindingFinding, fieldPath, isFieldType } from './binding.js';
import { isList, ownData, ownLength, ownList, ownRecord } from './own-data.js';

/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').FieldBinding['mode']} BindingMode */
/** @typedef {{ name: string, title: string, type: FieldSchema['type'] }} DocField */

const apply = Reflect.apply, define = Object.defineProperty, hasOwn = Object.hasOwn, create = Object.create;
const trim = String.prototype.trim, setHas = Set.prototype.has;

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);
const PROBE = 'field';
export const MAX_DOC_FIELDS = 500;
export const TOO_MANY_FIELDS = `A draft can have at most ${MAX_DOC_FIELDS} document fields.`;

/** Appends `value` as own data: no setter on Array.prototype runs. @param {unknown[]} list @param {unknown} value */
function append(list, value) {
  define(list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** A record's own data, or null for a list, a value that is no object, or one a trap makes unreadable.
 * @param {unknown} value */
function record(value) {
  return value !== null && typeof value === 'object' && !isList(value) ? ownData(value) : null;
}

/**
 * The field types the binding model lets this block take, in a stable order. The block's id and type are its own.
 * @param {BindingBlock} block @param {BindingMode} [mode] @returns {FieldSchema['type'][]}
 */
export function compatibleTypes(block, mode) {
  const data = ownRecord(block);
  const probe = { id: data.id, type: data.type, binding: { field: PROBE, mode } };
  /** @type {FieldSchema['type'][]} */ const types = [];
  for (let i = 0; i < TYPES.length; i++) {
    const schema = { type: 'document', fields: [{ name: PROBE, title: PROBE, type: TYPES[i] }] };
    if (!bindingFinding(/** @type {any} */ (probe), /** @type {any} */ (schema), 'binding')) append(types, TYPES[i]);
  }
  return types;
}

/** Why a field's own data cannot join a list that holds a name when `taken(name)`, or ''.
 * @param {(name: string) => boolean} taken @param {Record<string, unknown>} data */
function issueOf(taken, data) {
  const name = data.name, title = data.title;
  if (!fieldPath(name)) return 'field-name';
  if (taken(/** @type {string} */ (name))) return 'field-exists';
  if (typeof title !== 'string' || !apply(trim, title, [])) return 'field-title';
  if (!isFieldType(data.type)) return 'field-type';
  return '';
}

/**
 * A new field request the field list can take, or why not. A field list's names and the request are read as own
 * data, a Set with its own `has` taken at load; one a trap makes unreadable is no field.
 * @param {DocField[] | Set<string>} fields @param {DocField} field
 */
export function fieldIssue(fields, field) {
  const data = record(field);
  if (!data) return 'field-name';
  const listed = isList(fields) ? ownList(fields).items : null;
  return issueOf((name) => {
    if (!listed) {
      try {
        return apply(setHas, fields, [name]) === true;
      } catch {
        return false;
      }
    }
    for (let i = 0; i < listed.length; i++) if (ownRecord(listed[i]).name === name) return true;
    return false;
  }, data);
}

/** A record of names with no prototype, so no key it lacks is found on Object.prototype. */
function names() {
  /** @type {Record<string, true>} */ const seen = create(null);
  return { seen, taken: (/** @type {string} */ name) => hasOwn(seen, name) };
}

/**
 * Why a saved field list is not one, or '' when it is: a list of distinct `{ name, title, type }` fields. A hole,
 * an inherited item or one a trap makes unreadable is not a field; a list whose length cannot be read is no list.
 * @param {unknown} fields
 */
export function fieldsError(fields) {
  const length = ownLength(fields);
  if (length < 0) return 'Fields must be a list.';
  if (length > MAX_DOC_FIELDS) return TOO_MANY_FIELDS;
  const items = ownData(fields), { seen, taken } = names();
  for (let i = 0; i < length; i++) {
    const key = '' + i, data = items && hasOwn(items, key) ? record(items[key]) : null;
    const issue = data ? issueOf(taken, data) : 'field';
    if (issue) return `Field ${i + 1} is not a document field (${issue}).`;
    seen[/** @type {string} */ (/** @type {Record<string, unknown>} */ (data).name)] = true;
  }
  return '';
}

/** The types in both lists, in `a`'s order. @template T @param {readonly T[]} a @param {readonly T[]} b */
function shared(a, b) {
  /** @type {T[]} */ const both = [];
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (a[i] === b[j]) {
        append(both, a[i]);
        break;
      }
    }
  }
  return both;
}

/** The first item, never one from Array.prototype. @template T @param {readonly T[]} list @returns {T | undefined} */
const first = (list) => (list.length > 0 ? list[0] : undefined);

/**
 * The document's fields for this section: the saved list's valid fields, in order, then one field for each bound
 * name the list lacks. A missing or broken list reads as empty, so an old draft keeps its bound blocks' fields.
 * @param {unknown} fields @param {{ blocks?: unknown } | null | undefined} section @returns {DocField[]}
 */
export function docFields(fields, section) {
  /** @type {DocField[]} */ const list = [];
  const { seen, taken } = names();
  const saved = ownList(fields).items;
  for (let i = 0; i < saved.length; i++) {
    const data = record(saved[i]);
    if (!data || issueOf(taken, data)) continue;
    const name = /** @type {string} */ (data.name);
    append(list, { name, title: data.title, type: data.type });
    seen[name] = true;
  }
  /** @type {Record<string, { types: DocField['type'][], defaultType: DocField['type'] | undefined }>} */
  const recovered = create(null);
  /** @type {string[]} */ const order = [];
  const blocks = ownList(ownRecord(section).blocks).items;
  for (let i = 0; i < blocks.length; i++) {
    const data = record(blocks[i]), binding = data && record(data.binding);
    if (!binding) continue;
    const name = binding.field, mode = /** @type {BindingMode} */ (binding.mode);
    if (!fieldPath(name) || taken(/** @type {string} */ (name))) continue;
    const key = /** @type {string} */ (name), block = /** @type {BindingBlock} */ ({ id: data.id, type: data.type });
    const types = compatibleTypes(block, mode);
    if (hasOwn(recovered, key)) {
      recovered[key].types = shared(recovered[key].types, types);
    } else {
      recovered[key] = { types, defaultType: first(types) ?? first(compatibleTypes(block)) };
      append(order, key);
    }
  }
  // Keep a field visible even in an older draft with conflicting bindings. A save checks each binding.
  for (let i = 0; i < order.length; i++) {
    const entry = recovered[order[i]];
    append(list, { name: order[i], title: order[i], type: first(entry.types) ?? entry.defaultType });
  }
  return list;
}

