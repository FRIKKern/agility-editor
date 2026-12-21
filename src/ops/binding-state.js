// The binding state as binding.js sees it in one call: the caller's section, blocks, schema, fields and doc, read
// once each through the call's reader. What the op compares is kept in records and lists of ours; what a helper is
// handed is a copy with no prototype; and what the result stores is either the caller's own untouched object or
// one we built, so no caller object is read again after the call.
import { descriptor } from './binding-inverse.js';
import { DEPTH, MISSING, append, isObject, put } from './binding-read.js';
import { OpRefused } from './place.js';

/** @typedef {import('./binding-read.js').Reader} Reader */
/** @typedef {import('./binding-read.js').Slot} Slot */
/** @typedef {{ __proto__: null, r: Reader, state: object, section: object, schema: object, doc: unknown,
 *   blocks: unknown[], ids: unknown[], fields: unknown[], names: unknown[], types: unknown[] }} View */

const create = Object.create, apply = Reflect.apply, defineProperty = Object.defineProperty;
const ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn, describe = Reflect.getOwnPropertyDescriptor;
const isArray = Array.isArray;
/** A name or type the model may compare: a caller's object never is one. @param {unknown} value */
const plain = (value) => (isObject(value) || typeof value === 'function' ? undefined : value);

/** @param {Reader} r @param {unknown} state @returns {View} */
export function view(r, state) {
  if (typeof state === 'function' || !isObject(state))
    throw new OpRefused('state', 'the binding state is a record');
  const section = r.own('state', state, 'section'), schema = r.own('state', state, 'schema');
  const doc = r.own('state', state, 'doc');
  if (!r.record('state', section) || !r.record('state', schema) || typeof doc === 'function')
    throw new OpRefused('state', 'the binding state needs a section, a schema and a doc as data');
  const blocks = r.items('state', r.own('state', section, 'blocks'));
  const fields = r.items('state', r.own('state', schema, 'fields'));
  /** @type {View} */ const seen = { __proto__: null, r, state, section, schema, doc, blocks, ids: [], fields,
    names: [], types: [] };
  for (let i = 0; i < blocks.length; i++) put(seen.ids, i, r.own('state', blocks[i], 'id'));
  for (let i = 0; i < fields.length; i++) {
    put(seen.names, i, plain(r.own('state', fields[i], 'name')));
    put(seen.types, i, plain(r.own('state', fields[i], 'type')));
  }
  return seen;
}

/** The index of `value` in our `list`, else -1. @param {unknown[]} list @param {unknown} value */
export function indexOf(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return i;
  return -1;
}

/** `{ ...value }` from its own enumerable data, string and symbol keys alike; an accessor is refused, not run.
 * @param {Reader} r @param {object} value @param {Record<PropertyKey, unknown>} [out]
 * @returns {Record<PropertyKey, unknown>} */
export function spread(r, value, out = {}) {
  const keys = r.keys('state', value);
  for (let i = 0; i < keys.length; i++) {
    const read = r.slot('state', value, keys[i]);
    if (read === MISSING || !read.enumerable) continue;
    if (!read.data) throw new OpRefused('state', 'the binding state must hold its fields as data');
    put(out, keys[i], read.value);
  }
  return out;
}

// What the model's helpers read of a block: they are handed these, copied as data, and nothing else.
const READ = ['id', 'type', 'text', 'binding'];

/** The parts of a block the model's helpers read, each copied as data into a record with no prototype.
 * @param {View} v @param {number} index @returns {Record<PropertyKey, unknown>} */
export function blockData(v, index) {
  const block = v.blocks[index];
  if (!v.r.record('state', block)) throw new OpRefused('state', 'a block is a record');
  /** @type {Record<PropertyKey, unknown>} */ const data = create(null);
  for (let i = 0; i < READ.length; i++) {
    const read = v.r.slot('state', /** @type {object} */ (block), READ[i]);
    if (read === MISSING || !read.enumerable) continue;
    if (!read.data) throw new OpRefused('state', 'the binding state must hold its fields as data');
    put(data, READ[i], v.r.copy('state', read.value));
  }
  return data;
}

/** The block as it is stored: its own data, with what the helper `projected` added or removed of the parts it
 * was handed, and no binding. @param {View} v @param {number} index @param {Record<PropertyKey, unknown>} given
 * @param {object} projected */
export function storedBlock(v, index, given, projected) {
  const out = spread(v.r, /** @type {object} */ (v.blocks[index]));
  const keys = apply(ownKeys, undefined, [given]);
  for (let i = 0; i < keys.length; i++) if (!apply(hasOwn, undefined, [projected, keys[i]])) delete out[keys[i]];
  const made = apply(ownKeys, undefined, [projected]);
  for (let i = 0; i < made.length; i++) {
    if (made[i] !== 'binding') put(out, made[i], thaw(apply(describe, undefined, [projected, made[i]]).value));
  }
  delete out.binding;
  return out;
}

/** A field path no deeper than DEPTH. @param {string[] | undefined} path */
export function checkedPath(path) {
  if (path && path.length > DEPTH) throw new OpRefused('binding-path', `a field path is at most ${DEPTH} deep`);
  return path;
}

/** Our own copied data as ordinary records and lists, for what the result stores. @param {unknown} value
 * @returns {unknown} */
export function thaw(value) {
  if (!isObject(value)) return value;
  const list = apply(isArray, undefined, [value]);
  /** @type {Record<string, unknown> | unknown[]} */ const to = list ? [] : {};
  const keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    if (!list || keys[i] !== 'length') put(to, keys[i], thaw(apply(describe, undefined, [value, keys[i]]).value));
  }
  return to;
}

/** The schema as the model's helpers see it: each field's name and type, with no prototype.
 * @param {View} v @param {{ name: unknown, type: unknown }} [extra] */
export function schemaData(v, extra) {
  /** @type {unknown[]} */ const fields = [];
  for (let i = 0; i < v.names.length; i++) append(fields, { __proto__: null, name: v.names[i], type: v.types[i] });
  if (extra) append(fields, { __proto__: null, name: extra.name, type: extra.type });
  return /** @type {import('../model/binding.js').DocSchema} */ (/** @type {unknown} */ ({ __proto__: null, fields }));
}

/** The doc's value at `path` as a copy, inside records of ours along the path; what of it cannot be reached as own
 * data is left out, as the model's own reads leave it out. @param {View} v @param {string[]} path */
export function docAt(v, path) {
  checkedPath(path);
  let value = v.doc;
  for (let i = 0; i < path.length; i++) {
    if (!v.r.record('state', value)) return create(null);
    const read = v.r.slot('state', /** @type {object} */ (value), path[i]);
    if (!read.data) return create(null);
    value = read.value;
  }
  if (typeof value === 'function' || typeof value === 'symbol') return create(null);
  value = v.r.copy('binding-value', value);
  for (let i = path.length - 1; i >= 0; i--) {
    const parent = create(null);
    put(parent, path[i], value);
    value = parent;
  }
  return value;
}

/** A data slot, as the result stores it. @param {unknown} value @returns {Slot} */
export const dataSlot = (value) => ({ __proto__: null, data: true, value, get: undefined, set: undefined,
  writable: true, enumerable: true, configurable: true });

/** The doc with `key` replaced, or removed with no `entry`: same prototype, every other own slot as it was.
 * @param {View} v @param {object} doc @param {PropertyKey} key @param {Slot} [entry] @returns {object} */
function replaceSlot(v, doc, key, entry) {
  const out = create(/** @type {object | null} */ (v.r.proto('state', doc))), keys = v.r.keys('state', doc);
  let placed = false;
  for (let i = 0; i < keys.length; i++) {
    const read = keys[i] === key ? entry : v.r.slot('state', doc, keys[i]);
    if (keys[i] === key) placed = true;
    if (read && read !== MISSING) apply(defineProperty, undefined, [out, keys[i], descriptor(read)]);
  }
  if (!placed && entry) apply(defineProperty, undefined, [out, key, descriptor(entry)]);
  return out;
}

/** @typedef {{ __proto__: null, path: string[], entry?: Slot }} ValueChange */
/** @typedef {{ __proto__: null, doc: unknown, back?: ValueChange }} Changed */

/** Store the first changed slot, including a parent created for a missing path.
 * @param {View} v @param {unknown} doc @param {string[]} path @param {number} at @param {Slot} [entry]
 * @returns {Changed} */
export function changeValue(v, doc, path, at, entry) {
  checkedPath(path);
  /** @type {Changed} */ const same = { __proto__: null, doc };
  if (!v.r.record('state', doc)) throw new OpRefused('state', 'the doc is a record');
  const record = /** @type {object} */ (doc), key = path[at];
  const prior = v.r.slot('state', record, key);
  if (prior !== MISSING && !prior.data)
    throw new OpRefused('binding-path', 'a field path must traverse data properties');
  if (at + 1 < path.length) {
    if (prior !== MISSING && v.r.record('state', prior.value)) {
      const nested = changeValue(v, prior.value, path, at + 1, entry);
      if (!nested.back) return same;
      /** @type {string[]} */ const back = [key];
      for (let i = 0; i < nested.back.path.length; i++) append(back, nested.back.path[i]);
      const kept = dataSlot(nested.doc);
      kept.writable = prior.writable; kept.enumerable = prior.enumerable; kept.configurable = prior.configurable;
      const restored = { __proto__: null, path: back, entry: nested.back.entry };
      return { __proto__: null, doc: replaceSlot(v, record, key, kept), back: restored };
    }
    if (!entry) return same;
    if (prior.value != null) throw new OpRefused('binding-path', 'a field path must traverse records');
    let value = entry.value;
    for (let i = path.length - 1; i > at; i--) {
      const parent = {};
      put(parent, path[i], value);
      value = parent;
    }
    entry = dataSlot(value);
  }
  if (prior === MISSING && !entry) return same;
  /** @type {ValueChange} */
  const back = { __proto__: null, path: [key], entry: prior === MISSING ? undefined : prior };
  return { __proto__: null, doc: replaceSlot(v, record, key, entry), back };
}
