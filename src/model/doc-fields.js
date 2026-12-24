// The draft's document fields, which a page's blocks may bind to, saved beside its section. A list read back is
// cleaned the same way on every side, and a field keeps what it says. A safe binding path missing from the list
// brings its field back, titled by its name, to re-pick or rename.
// Input is read as own data, once per call: no getter, inherited key, hole or trap supplies a field, and
// none throws. Builtins are taken at load and results defined, so no member a page replaces decides one.
import { bindingFinding, fieldPath, isFieldType } from './binding.js';
import { wholeFields } from './whole-field.js';

/** @typedef {import('./binding.js').FieldSchema} FieldSchema */
/** @typedef {import('./binding.js').BindingBlock} BindingBlock */
/** @typedef {import('./binding.js').FieldBinding['mode']} BindingMode */
/** @typedef {{ name: string, title: string, type: FieldSchema['type'] }} DocField */
/** @typedef {{ name: unknown, title: unknown, type: unknown }} FieldData */

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, define = Object.defineProperty;
const describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, create = Object.create;
const isArray = Array.isArray, isSafe = Number.isSafeInteger, trim = String.prototype.trim;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const setHas = Set.prototype.has;

const TYPES = /** @type {FieldSchema['type'][]} */ (['string', 'text', 'portableDoc', 'image', 'url', 'boolean',
  'number']);
const PROBE = 'field';
export const MAX_DOC_FIELDS = 500;
export const TOO_MANY_FIELDS = `A draft can have at most ${MAX_DOC_FIELDS} document fields.`;

// What a trap made unreadable, and keys for a value's facts beside its own string keys.
const UNREADABLE = create(null), LIST = create(null), LENGTH = create(null), INDEXES = create(null);

/** Defines `value` at `at` as own data: no setter on Array.prototype runs. @param {unknown[]} list
 * @param {number} at @param {unknown} value */
const put = (list, at, value) => define(list, at, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
  enumerable: true, writable: true, configurable: true }));
/** @param {unknown[]} list @param {unknown} value */
const append = (list, value) => put(list, list.length, value);

/** @param {unknown} value @returns {value is object} */
const isObject = (value) => value !== null && typeof value === 'object';

/** A reader for one call: each fact about a value is read once and kept, so a stateful proxy or the same list or
 * field met twice gives one answer. A numeric key and its string are one key. */
function reader() {
  const facts = new SavedMap();
  /** @param {object} value @param {unknown} key @param {() => unknown} read */
  const once = (value, key, read) => {
    let kept = apply(mapGet, facts, [value]);
    if (kept === undefined) apply(mapSet, facts, [value, kept = new SavedMap()]);
    if (apply(mapHas, kept, [key])) return apply(mapGet, kept, [key]);
    const fact = read();
    apply(mapSet, kept, [key, fact]);
    return fact;
  };
  /** Whether `value` is a list; a revoked proxy is none. @param {unknown} value */
  const isList = (value) => isObject(value) && once(value, LIST, () => {
    try {
      return isArray(value);
    } catch {
      return false;
    }
  }) === true;
  /** Own enumerable data at `key`, undefined when none, or UNREADABLE when a trap throws.
   * @param {unknown} value @param {string | number} key */
  const own = (value, key) => {
    if (!isObject(value)) return undefined;
    const name = typeof key === 'number' ? '' + key : key;
    return once(value, name, () => {
      try {
        const entry = describe(value, name);
        return entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value') ? entry.value : undefined;
      } catch {
        return UNREADABLE;
      }
    });
  };
  /** A list's own `length`, 0 to 2^32 - 1, or -1 when it is no list or its length cannot be read as data.
   * @param {unknown} list @returns {number} */
  const lengthOf = (list) => (isList(list) ? /** @type {number} */ (once(/** @type {object} */ (list), LENGTH, () => {
    try {
      const entry = describe(list, 'length'), length = entry !== undefined && hasOwn(entry, 'value') ? entry.value : -1;
      return isSafe(length) && length >= 0 && length <= 0xffffffff ? length : -1;
    } catch {
      return -1;
    }
  })) : -1);
  /** A list's own index keys below its length, ascending; a hole names none. @param {unknown} list */
  const indexes = (list) => {
    const length = lengthOf(list);
    return length < 0 ? [] : /** @type {number[]} */ (once(/** @type {object} */ (list), INDEXES, () => {
      /** @type {number[]} */ const at = [];
      let keys;
      try {
        keys = ownKeys(/** @type {object} */ (list));
      } catch {
        return at;
      }
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i], index = typeof key === 'string' ? +key : -1;
        if (!isSafe(index) || index < 0 || index >= length || '' + index !== key) continue;
        // A proxy may give its indexes out of order: each is put in its place.
        let to = at.length;
        for (; to > 0 && at[to - 1] > index; to--) put(at, to, at[to - 1]);
        put(at, to, index);
      }
      return at;
    }));
  };
  /** A list's own items, in index order. @param {unknown} list */
  const items = (list) => {
    const at = indexes(list), out = [];
    for (let i = 0; i < at.length; i++) append(out, own(list, at[i]));
    return out;
  };
  /** A record, an object that is no list, or null. @param {unknown} value @returns {object | null} */
  const record = (value) => (isObject(value) && value !== UNREADABLE && !isList(value) ? value : null);
  /** Own data at `key`; unreadable reads as none. @param {unknown} value @param {string} key */
  const data = (value, key) => {
    const got = own(value, key);
    return got === UNREADABLE ? undefined : got;
  };
  /** A field's name, title and type, or null for no record or an unreadable one.
   * @param {unknown} value @returns {FieldData | null} */
  const field = (value) => {
    const fields = record(value);
    if (!fields) return null;
    const name = own(fields, 'name'), title = own(fields, 'title'), type = own(fields, 'type');
    return name === UNREADABLE || title === UNREADABLE || type === UNREADABLE ? null : { name, title, type };
  };
  return { isList, lengthOf, own, items, record, data, field };
}

/**
 * Standalone field choices and recovery default to rich on rich-text.
 * @param {BindingBlock} block @param {BindingMode} [mode] @returns {FieldSchema['type'][]}
 */
export function compatibleTypes(block, mode) {
  const type = reader().data(block, 'type');
  if (type === 'rich-text' && mode === undefined) mode = 'rich';
  const probe = { type, binding: { field: PROBE, mode } };
  /** @type {FieldSchema['type'][]} */ const types = [];
  for (let i = 0; i < TYPES.length; i++) {
    const schema = { type: 'document', fields: [{ name: PROBE, title: PROBE, type: TYPES[i] }] };
    if (!bindingFinding(/** @type {any} */ (probe), /** @type {any} */ (schema), 'binding')) append(types, TYPES[i]);
  }
  return types;
}

/** Why a field can't join a list that holds a name when `taken(name)`, or ''.
 * @param {(name: string) => boolean} taken @param {FieldData} data */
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
  const read = reader(), data = read.field(field);
  if (!data) return 'field-name';
  const listed = read.isList(fields) ? read.items(fields) : null;
  return issueOf((name) => {
    if (!listed) {
      try {
        return apply(setHas, fields, [name]) === true;
      } catch {
        return false;
      }
    }
    for (let i = 0; i < listed.length; i++) if (read.data(read.record(listed[i]), 'name') === name) return true;
    return false;
  }, data);
}

/** Names kept with no prototype, so no key it lacks is found on Object.prototype. */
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
  const read = reader(), length = read.lengthOf(fields);
  if (length < 0) return 'Fields must be a list.';
  if (length > MAX_DOC_FIELDS) return TOO_MANY_FIELDS;
  const { seen, taken } = names();
  for (let i = 0; i < length; i++) {
    const data = read.field(read.own(fields, i)), issue = data ? issueOf(taken, data) : 'field';
    if (issue) return `Field ${i + 1} is not a document field (${issue}).`;
    seen[/** @type {string} */ (/** @type {FieldData} */ (data).name)] = true;
  }
  return '';
}

/** The types in both lists, in `a`'s order. @template T @param {readonly T[]} a @param {readonly T[]} b */
function shared(a, b) {
  /** @type {T[]} */ const both = [];
  for (let i = 0; i < a.length; i++) {
    let j = 0;
    while (j < b.length && b[j] !== a[i]) j++;
    if (j < b.length) append(both, a[i]);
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
  const read = reader();
  /** @type {DocField[]} */ const list = [];
  const { seen, taken } = names(), whole = wholeFields(read.data);
  const saved = read.items(fields);
  for (let i = 0; i < saved.length; i++) {
    const data = read.field(saved[i]);
    if (!data || issueOf(taken, data)) continue;
    const name = /** @type {string} */ (data.name);
    append(list, whole(saved[i], data));
    seen[name] = true;
  }
  /** @type {Record<string, { types: DocField['type'][], defaultType: DocField['type'] | undefined }>} */
  const recovered = create(null);
  /** @type {string[]} */ const order = [];
  const blocks = read.items(read.data(read.record(section), 'blocks'));
  for (let i = 0; i < blocks.length; i++) {
    const data = read.record(blocks[i]), binding = read.record(read.data(data, 'binding'));
    if (!binding) continue;
    const name = read.data(binding, 'field'), mode = /** @type {BindingMode} */ (read.data(binding, 'mode'));
    if (!fieldPath(name) || taken(/** @type {string} */ (name))) continue;
    const key = /** @type {string} */ (name);
    const block = /** @type {BindingBlock} */ ({ id: read.data(data, 'id'), type: read.data(data, 'type') });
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
