// The caller's field-creation state as field-create.js sees it: the state, its section, blocks, schema, fields and doc,
// each read once per call as own data (field-create-read.js), and the next state built from those reads alone. A
// slot the gesture does not touch keeps the caller's own value, and the doc keeps its prototype and every descriptor,
// accessors included, so no getter runs. The state, section, schema and doc must be records and blocks and fields
// exact lists, each of them data; anything else is refused as `field-state` before any trap of it fires.
import { MISSING, isData, protoTag, put, readOf, refuse, valueAt, visit } from './field-create-read.js';

/** @typedef {import('./field-create-read.js').Call} Call */

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedMap = Map;
const apply = SavedReflect.apply, construct = SavedReflect.construct, ownKeys = SavedReflect.ownKeys;
const describe = SavedReflect.getOwnPropertyDescriptor, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const create = SavedObject.create, is = SavedObject.is, isArray = SavedArray.isArray;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;

const STATE = 'blocks, values and schema are required';

/** @typedef {import('./field-create-read.js').Read} Read */
/** @typedef {{ __proto__: null, item: unknown, read: Read | null, id: unknown, field: unknown }} Item */
/** @typedef {{ __proto__: null, state: Read, section: Read, schema: Read, doc: Read, blocks: Item[], fields: Item[],
 *   readOnly: boolean }} View */

/** A record or list of `state`, read; a function, a primitive or the wrong shape is refused as `field-state`, and so
 * is an accessor on it. @param {Call} call @param {unknown} value @param {number} depth @param {boolean} list
 * @param {boolean} accessors */
function shapeAt(call, value, depth, list, accessors) {
  visit(call, depth);
  if (value === null || typeof value !== 'object') throw refuse('field-state', STATE);
  const read = readOf(call, value, 'field-state');
  if (read.list !== list) throw refuse('field-state', STATE);
  for (let i = 0; !accessors && i < read.entries.length; i++)
    if (read.entries[i] !== MISSING && !isData(read.entries[i])) throw refuse('field-state', STATE);
  return read;
}

/** The own data at `key`, the look charged. @param {Call} call @param {Read} read @param {string} key
 * @param {number} depth */
function look(call, read, key, depth) {
  visit(call, depth);
  return valueAt(read, key);
}

/** An item of blocks or fields with its own `id` and `field` (a binding's) or `name` and `key` read.
 * @param {Call} call @param {unknown} item @param {boolean} block @returns {Item} */
function itemOf(call, item, block) {
  visit(call, 3);
  /** @type {Item} */ const out = { __proto__: null, item, read: null, id: undefined, field: undefined };
  if (item === null || typeof item !== 'object') return out;
  const read = readOf(call, item, block ? 'block' : 'field-state');
  if (read.list) return out;
  out.read = read;
  out.id = look(call, read, block ? 'id' : 'name', 4);
  const inner = block ? look(call, read, 'binding', 4) : look(call, read, 'key', 4);
  if (!block) out.field = inner;
  else if (inner !== null && typeof inner === 'object') {
    const binding = readOf(call, inner, 'block');
    if (!binding.list) out.field = look(call, binding, 'field', 5);
  }
  return out;
}

/** The state read once per call. @param {Call} call @param {unknown} state @returns {View} */
export function viewOf(call, state) {
  const top = shapeAt(call, state, 0, false, false);
  const section = shapeAt(call, look(call, top, 'section', 1), 1, false, false);
  const schema = shapeAt(call, look(call, top, 'schema', 1), 1, false, false);
  const doc = shapeAt(call, look(call, top, 'doc', 1), 1, false, true);
  const blocks = shapeAt(call, look(call, section, 'blocks', 2), 2, true, false);
  const fields = shapeAt(call, look(call, schema, 'fields', 2), 2, true, false);
  /** @type {View} */ const view = { __proto__: null, state: top, section, schema, doc, blocks: [], fields: [],
    readOnly: look(call, top, 'readOnly', 1) === true || look(call, section, 'readOnly', 2) === true };
  for (let i = 0; i < blocks.items.length; i++) put(view.blocks, i, itemOf(call, blocks.items[i], true));
  for (let i = 0; i < fields.items.length; i++) put(view.fields, i, itemOf(call, fields.items[i], false));
  return view;
}

/** A fresh record of `read`'s own enumerable data, each key in `changes` set in place or added after.
 * @param {Read} read @param {Record<string, unknown>} changes @returns {Record<PropertyKey, unknown>} */
export function rebuilt(read, changes) {
  /** @type {Record<PropertyKey, unknown>} */ const out = {};
  for (let i = 0; i < read.keys.length; i++) {
    const key = read.keys[i], entry = read.entries[i];
    if (!isData(entry) || entry.enumerable !== true) continue;
    put(out, key, typeof key === 'string' && apply(hasOwn, undefined, [changes, key]) ? changes[key] : entry.value);
  }
  const names = apply(ownKeys, undefined, [changes]);
  for (let i = 0; i < names.length; i++) if (!apply(hasOwn, undefined, [out, names[i]]))
    put(out, names[i], changes[/** @type {string} */ (names[i])]);
  return out;
}

/** A fresh list of `items` with `at` replaced by `value`, or dropped when `drop`, or `value` added when `at` is -1.
 * @param {Item[]} items @param {number} at @param {unknown} value @param {boolean} [drop] */
export function listWith(items, at, value, drop = false) {
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < items.length; i++) if (i !== at || !drop) put(out, out.length, i === at ? value : items[i].item);
  if (at < 0) put(out, out.length, value);
  return out;
}

/** The doc with every own descriptor and its prototype kept, `name` set to a data slot of `value` or removed.
 * @param {Read} doc @param {string} name @param {{ value: unknown } | null} slot */
export function docWith(doc, name, slot) {
  /** @type {Record<PropertyKey, unknown>} */ const slots = { __proto__: null };
  for (let i = 0; i < doc.keys.length; i++) {
    if (doc.entries[i] === MISSING || doc.keys[i] === name) continue;
    /** @type {Record<string, unknown>} */ const entry = { __proto__: null };
    const names = apply(ownKeys, undefined, [doc.entries[i]]);
    for (let j = 0; j < names.length; j++) put(entry, names[j], doc.entries[i][/** @type {'value'} */ (names[j])]);
    put(slots, doc.keys[i], entry);
  }
  if (slot) {
    put(slots, name, { __proto__: null, value: slot.value, enumerable: true, configurable: true, writable: true });
  }
  return apply(create, undefined, [doc.proto, slots]);
}

/** @param {unknown} proto */
const plainProto = (proto) => proto === null || proto === OBJECT || proto === ARRAY;

/** Whether two of this module's copies hold the same data; every visit, a fast return and a memo hit included, and
 * every key spend the call's steps, the depth held first. `seen` is this comparison's own.
 * @param {Call} call @param {unknown} a @param {unknown} b @param {number} [depth]
 * @param {Map<object, unknown>} [seen] @returns {boolean} */
export function sameData(call, a, b, depth = 0, seen = construct(SavedMap, [])) {
  visit(call, depth);
  if (apply(is, undefined, [a, b])) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const proto = protoTag(a);
  if (proto !== protoTag(b) || !plainProto(proto)) return false;
  const known = apply(mapGet, seen, [a]);
  if (known !== undefined) return known === b;
  apply(mapSet, seen, [a, b]);
  const left = apply(ownKeys, undefined, [a]), right = apply(ownKeys, undefined, [b]);
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    visit(call, depth + 1);
    const one = apply(describe, undefined, [a, left[i]]), two = apply(describe, undefined, [b, left[i]]);
    if (!two || one.enumerable !== two.enumerable) return false;
    if (!sameData(call, one.value, two.value, depth + 1, seen)) return false;
  }
  return true;
}

/** A frozen plain copy of a copy's enumerable data, as the doc will hold it; anything else is refused as
 * `binding-value`. @param {unknown} value @param {Map<object, unknown>} [seen] @returns {unknown} */
export function plainOf(value, seen = construct(SavedMap, [])) {
  if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
    return value;
  if (typeof value !== 'object' || !plainProto(protoTag(value)))
    throw refuse('binding-value', 'field content must be plain data');
  const known = apply(mapGet, seen, [value]);
  if (known !== undefined) return known;
  const copy = /** @type {Record<PropertyKey, unknown>} */ (apply(isArray, undefined, [value]) ? [] : {});
  apply(mapSet, seen, [value, copy]);
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    const entry = apply(describe, undefined, [value, keys[i]]);
    if (typeof keys[i] === 'string' && entry.enumerable) put(copy, keys[i], plainOf(entry.value, seen));
  }
  return freeze(copy);
}
