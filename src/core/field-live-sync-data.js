// The reads field-live-sync.js makes of binding state, each through one call of field-live-sync-read.js: a member
// read as `value.key` reads it (a missing value is a TypeError, a primitive has none) but from own data only, a
// list as a dense list, a schema field as a copy of the four parts this module uses, a Document Field's stored value
// by its path, and two values compared by their own data. Copies a spread would make are built from own data too.
import { fieldPath } from '../model/binding.js';
import {
  dataAt, enumerableKeys, exactLength, field, grow, heightOf, isData, MISSING, put, read, slot, touch, typeError,
  visit,
} from './field-live-sync-read.js';

/** @typedef {import('./field-live-sync-read.js').Call} Call */
/** @typedef {{ __proto__?: null, name: unknown, type: unknown, readOnly: unknown, required: unknown }} FieldCopy */
/** @typedef {import('./field-live-sync-read.js').Raw} Raw */
/** @typedef {{ value: object, length: number, entry: Raw }} List */

const apply = Reflect.apply, construct = Reflect.construct, is = Object.is, OBJECT = Object.prototype;
const SavedWeakMap = WeakMap;
const WeakHas = WeakMap.prototype.has, WeakGet = WeakMap.prototype.get, WeakSet = WeakMap.prototype.set;

/** `value[key]` from own data: a missing value is refused as a TypeError, a primitive has no members, and a key
 * the object does not list is undefined. @param {Call} call @param {unknown} value @param {string} key
 * @param {number} depth */
export function own(call, value, key, depth) {
  const entry = visit(call, value, depth);
  if (value === null || value === undefined) return typeError(`cannot read ${key} of ${value}`);
  touch(call, depth + 1);
  if (entry === null) return undefined;
  grow(entry, 1);
  const found = field(/** @type {object} */ (value), entry, key);
  return found === MISSING ? undefined : found;
}

/** `value` as a dense list, or a TypeError naming `what`. @param {Call} call @param {unknown} value
 * @param {number} depth @param {string} what @returns {List} */
export function listOf(call, value, depth, what) {
  const entry = visit(call, value, depth);
  if (entry === null || !entry.list) return typeError(`${what} is not a list`);
  const list = /** @type {object} */ (value);
  return { value: list, length: exactLength(list, entry), entry };
}

/** The item at `index`, which the caller keeps below the list's length. @param {List} list @param {number} index */
export const itemAt = (list, index) => dataAt(list.value, list.entry, `${index}`);

/** The section's blocks. @param {Call} call @param {unknown} state */
export const blocksOf = (call, state) =>
  listOf(call, own(call, own(call, state, 'section', 0), 'blocks', 1), 2, 'section.blocks');

/** The schema's field list. @param {Call} call @param {unknown} state */
export const fieldsOf = (call, state) =>
  listOf(call, own(call, own(call, state, 'schema', 0), 'fields', 1), 2, 'schema.fields');

/** The four parts of a schema field this module uses, read once. @param {Call} call @param {unknown} entry
 * @returns {FieldCopy} */
export function fieldCopy(call, entry) {
  return { __proto__: null, name: own(call, entry, 'name', 3), type: own(call, entry, 'type', 3),
    readOnly: own(call, entry, 'readOnly', 3), required: own(call, entry, 'required', 3) };
}

/** The schema as bindingFinding reads it, read here first: its field list held to its own length before any item
 * is described, each field's name and type read once into records with no prototype. A schema or field list that
 * is no record or list is handed on with no fields, so bindingFinding reports it as before.
 * @param {Call} call @param {unknown} state */
export function schemaCopy(call, state) {
  const schema = own(call, state, 'schema', 0);
  /** @type {Record<string, unknown>} */ const copy = { __proto__: null };
  if (schema === null || typeof schema !== 'object') return copy;
  const fields = own(call, schema, 'fields', 1), entry = visit(call, fields, 2);
  if (entry === null || !entry.list) return copy;
  const list = { value: /** @type {object} */ (fields), length: exactLength(/** @type {object} */ (fields), entry),
    entry };
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < list.length; i++) {
    const item = itemAt(list, i), raw = visit(call, item, 3);
    put(out, i, raw === null ? { __proto__: null }
      : { __proto__: null, name: own(call, item, 'name', 3), type: own(call, item, 'type', 3) });
  }
  put(copy, 'fields', out);
  return copy;
}

/** The first schema field named `name`, as `fields.find` finds it, or undefined. @param {Call} call
 * @param {unknown} state @param {unknown} name */
export function schemaField(call, state, name) {
  const fields = fieldsOf(call, state);
  for (let i = 0; i < fields.length; i++) {
    const entry = itemAt(fields, i);
    if (own(call, entry, 'name', 3) === name) return fieldCopy(call, entry);
  }
}

/** A Document Field's stored value: each part of its path an own data key of a record; anything else is undefined.
 * @param {Call} call @param {unknown} doc @param {unknown} name */
export function readValue(call, doc, name) {
  const parts = fieldPath(name);
  let value = doc;
  for (let i = 0; parts && i < parts.length; i++) {
    // A function is no record, as isRecord says: counted, never read.
    const entry = typeof value === 'function' ? (touch(call, i), null) : visit(call, value, i);
    touch(call, i + 1);
    const found = entry === null || entry.list ? MISSING : slot(/** @type {object} */ (value), entry, parts[i]);
    value = isData(found) ? /** @type {PropertyDescriptor} */ (found).value : undefined;
  }
  return value;
}

/** A document holding only the value already read for `name`, in records with no prototype, so projectBlock never
 * reads the caller's document a second time. @param {Call} call @param {unknown} doc @param {unknown} name */
export function docWith(call, doc, name) {
  /** @type {Record<string, unknown>} */ const root = { __proto__: null };
  const parts = fieldPath(name), value = readValue(call, doc, name);
  if (!parts || value === undefined) return root;
  let at = root;
  for (let i = 0; i < parts.length - 1; i++) {
    /** @type {Record<string, unknown>} */ const next = { __proto__: null };
    put(at, parts[i], next);
    at = next;
  }
  put(at, parts[parts.length - 1], value);
  return root;
}

/** Whether `a` and `b` hold the same own data, without relying on key order or running a getter: a list is held
 * to its own length, a record has no prototype or Object's, and a pair already met in this one comparison compares
 * as it did; each comparison starts with no pairs. @param {Call} call @param {unknown} a @param {unknown} b
 * @param {number} [depth] @param {WeakMap<object, unknown>} [seen] @returns {boolean} */
export function sameValue(call, a, b, depth = 0, seen = construct(SavedWeakMap, [])) {
  // Both sides are counted and the depth held first, so an equal primitive past the cap is refused too.
  touch(call, depth);
  touch(call, depth);
  if (is(a, b)) return true;
  // A primitive or a function is never the same as another value: it is never read, and no trap runs.
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = /** @type {object} */ (a), right = /** @type {object} */ (b);
  const first = read(call, left, depth), second = read(call, right, depth);
  if (first.list) {
    if (!second.list || exactLength(left, first) !== exactLength(right, second)) return false;
  } else if (second.list || (first.proto !== null && first.proto !== OBJECT)
    || (second.proto !== null && second.proto !== OBJECT)) return false;
  if (apply(WeakHas, seen, [left])) return apply(WeakGet, seen, [left]) === right;
  apply(WeakSet, seen, [left, right]);
  const keys = enumerableKeys(left, first);
  if (keys.length !== enumerableKeys(right, second).length) return false;
  for (let i = 0; i < keys.length; i++) {
    const one = slot(left, first, keys[i]), two = slot(right, second, keys[i]);
    if (two === MISSING || /** @type {PropertyDescriptor} */ (two).enumerable !== true || !isData(one)
      || !isData(two)) return false;
    const x = /** @type {PropertyDescriptor} */ (one).value, y = /** @type {PropertyDescriptor} */ (two).value;
    const same = sameValue(call, x, y, depth + 1, seen);
    grow(first, heightOf(call, x) + 1);
    grow(second, heightOf(call, y) + 1);
    if (!same) return false;
  }
  return true;
}

/** A record with no prototype holding `value`'s enumerable own data, string and symbol keys, as a spread copies it;
 * an enumerable accessor is refused, never run. Only state handed back to the caller is `plain`, an ordinary object
 * as the spread in main made it. @param {Call} call @param {unknown} value @param {number} depth
 * @param {boolean} [plain] @returns {Record<PropertyKey, unknown>} */
export function spread(call, value, depth, plain = false) {
  const entry = visit(call, value, depth);
  /** @type {Record<PropertyKey, unknown>} */ const out = plain ? {} : { __proto__: null };
  if (entry === null) return out;
  const record = /** @type {object} */ (value);
  for (let i = 0; i < entry.keys.length; i++) {
    const key = entry.keys[i], found = slot(record, entry, key);
    if (found !== MISSING && /** @type {PropertyDescriptor} */ (found).enumerable === true) {
      put(out, key, dataAt(record, entry, key));
      touch(call, depth + 1);
    }
  }
  grow(entry, 1);
  return out;
}

/** Each own key's descriptor copy, string and symbol keys, as Object.getOwnPropertyDescriptors gives them, in a
 * record with no prototype. @param {Call} call @param {unknown} value @param {number} depth */
export function descriptors(call, value, depth) {
  const entry = visit(call, value, depth);
  /** @type {Record<PropertyKey, PropertyDescriptor>} */ const out = { __proto__: null };
  if (entry === null) return { proto: null, out };
  const record = /** @type {object} */ (value);
  for (let i = 0; i < entry.keys.length; i++) {
    const found = slot(record, entry, entry.keys[i]);
    if (found !== MISSING) put(out, entry.keys[i], found);
  }
  return { proto: entry.proto, out };
}

/** The descriptor copy at `key`, or undefined. @param {Call} call @param {unknown} value @param {PropertyKey} key
 * @param {number} depth @returns {PropertyDescriptor | undefined} */
export function descriptorAt(call, value, key, depth) {
  const entry = visit(call, value, depth);
  if (entry === null) return undefined;
  const found = slot(/** @type {object} */ (value), entry, key);
  return found === MISSING ? undefined : /** @type {PropertyDescriptor} */ (found);
}

/** The value a descriptor copy holds, undefined for an accessor, as `descriptor.value` reads one with no planted
 * key. @param {PropertyDescriptor | undefined} found */
export const valueOf = (found) => found !== undefined && isData(found) ? found.value : undefined;
