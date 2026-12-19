// The binding state as binding.js sees it in one call: the caller's section, blocks, schema, fields and doc, read
// once each through the call's reader. What the op compares is kept in records and lists of ours; what a helper is
// handed is a copy with no prototype; and what the result stores is either the caller's own untouched object or
// one we built, so no caller object is read again after the call.
import { descriptor } from './binding-inverse.js';
import { MISSING, append, isObject, put } from './binding-read.js';
import { OpRefused } from './place.js';

/** @typedef {import('./binding-read.js').Reader} Reader */
/** @typedef {import('./binding-read.js').Slot} Slot */
/** @typedef {{ __proto__: null, r: Reader, state: object, section: object, schema: object, doc: unknown,
 *   blocks: unknown[], ids: unknown[], fields: unknown[], names: unknown[], types: unknown[] }} View */

const create = Object.create, apply = Reflect.apply, defineProperty = Object.defineProperty;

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
    put(seen.names, i, r.own('state', fields[i], 'name'));
    put(seen.types, i, r.own('state', fields[i], 'type'));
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

/** A block's own data with no prototype, its binding copied as data: what the model's helpers are handed.
 * @param {View} v @param {number} index @returns {Record<PropertyKey, unknown>} */
export function blockData(v, index) {
  const block = v.blocks[index];
  if (!v.r.record('state', block)) throw new OpRefused('state', 'a block is a record');
  const data = spread(v.r, /** @type {object} */ (block), create(null));
  if (data.binding !== undefined) put(data, 'binding', v.r.copy('state', data.binding));
  return data;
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

/** @typedef {{ path: string[], entry?: Slot }} ValueChange */

/** Store the first changed slot, including a parent created for a missing path.
 * @param {View} v @param {unknown} doc @param {string[]} path @param {number} at @param {Slot} [entry]
 * @returns {{ doc: unknown, back?: ValueChange }} */
export function changeValue(v, doc, path, at, entry) {
  if (!v.r.record('state', doc)) throw new OpRefused('state', 'the doc is a record');
  const record = /** @type {object} */ (doc), key = path[at];
  const prior = v.r.slot('state', record, key);
  if (prior !== MISSING && !prior.data)
    throw new OpRefused('binding-path', 'a field path must traverse data properties');
  if (at + 1 < path.length) {
    if (prior !== MISSING && v.r.record('state', prior.value)) {
      const nested = changeValue(v, prior.value, path, at + 1, entry);
      if (!nested.back) return { doc };
      /** @type {string[]} */ const back = [key];
      for (let i = 0; i < nested.back.path.length; i++) append(back, nested.back.path[i]);
      const kept = dataSlot(nested.doc);
      kept.writable = prior.writable; kept.enumerable = prior.enumerable; kept.configurable = prior.configurable;
      return { doc: replaceSlot(v, record, key, kept), back: { path: back, entry: nested.back.entry } };
    }
    if (!entry) return { doc };
    if (prior.value != null) throw new OpRefused('binding-path', 'a field path must traverse records');
    let value = entry.value;
    for (let i = path.length - 1; i > at; i--) {
      const parent = {};
      put(parent, path[i], value);
      value = parent;
    }
    entry = dataSlot(value);
  }
  if (prior === MISSING && !entry) return { doc };
  const back = { path: [key], entry: prior === MISSING ? undefined : prior };
  return { doc: replaceSlot(v, record, key, entry), back };
}
