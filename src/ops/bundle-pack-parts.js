// The parts bundle-pack.js builds a bundle from: the surface map, the binding inventory and the key diff. They read
// only data bundle-pack-read.js already copied, or records built here, and only by own keys, so no prototype supplies
// a member, and every built-in they call is taken at load.
import { bindingFinding, fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { canonical, hash } from './bundle-pack-hash.js';
import { put, sortKeys, spend } from './bundle-pack-read.js';

/** @typedef {import('../model/binding.js').DocSchema} DocSchema */
/** @typedef {import('./bundle-pack-read.js').Reader} Reader */
/** @typedef {Record<string, unknown>} Data */
/** @typedef {DocSchema['fields'][number]['type']} FieldType */

const SavedObject = Object, SavedArray = Array, SavedTypeError = TypeError;
const apply = Reflect.apply, construct = Reflect.construct, hasOwnSaved = SavedObject.hasOwn;
const keysSaved = SavedObject.keys, isArraySaved = SavedArray.isArray, sort = SavedArray.prototype.sort;
const trim = String.prototype.trim, exec = RegExp.prototype.exec, SavedURL = URL, canParse = URL.canParse;
const isFinite = Number.isFinite;
const SPACE = /[\s\\]/, LOCAL = /^(?:\/|#|\?|\.\.?\/)/, ABSOLUTE = /^(?:https?:\/\/|mailto:|tel:)/i;

/** @param {unknown} value @param {PropertyKey} key */
export const hasOwn = (value, key) => apply(hasOwnSaved, undefined, [value, key]);
/** @param {unknown} value @returns {value is unknown[]} */
export const isArray = (value) => apply(isArraySaved, undefined, [value]);
/** @param {object} value @returns {string[]} */
export const keysOf = (value) => apply(keysSaved, undefined, [value]);
/** @param {unknown} value @param {PropertyKey} key @returns {unknown} */
export const own = (value, key) => isDataRecord(value) && hasOwn(value, key)
  ? value[/** @type {string} */ (key)] : undefined;
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** @param {unknown} value */
export const named = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;
/** @param {string} a @param {string} b */
const order = (a, b) => a < b ? -1 : a > b ? 1 : 0;
/** A comparison by canonical JSON, each one spent from the call's budget. @param {Reader} reader */
export const byData = (reader) => (/** @type {unknown} */ a, /** @type {unknown} */ b) => {
  spend(reader, 1);
  return order(canonical(a, reader), canonical(b, reader));
};
/** @param {string} message @returns {never} */
export function fail(message) {
  throw construct(SavedTypeError, [message]);
}

/** @param {unknown} surfaces @param {Reader} reader @returns {Data} */
export function surfaceMap(surfaces, reader) {
  if (!isDataRecord(surfaces)) fail('expected a surface record');
  /** @type {Data} */ const entries = { __proto__: null };
  const tokens = keysOf(surfaces);
  for (let i = 0; i < tokens.length; i++) {
    const id = normalizeSurfaceId(tokens[i]);
    if (hasOwn(entries, id)) fail('supply email or mail once');
    const surface = surfaces[tokens[i]];
    const artifacts = [own(surface, 'checkpoint') ?? {}, own(surface, 'candidate') ?? {}];
    for (let j = 0; j < artifacts.length; j++) {
      const parity = own(artifacts[j], 'parity'), fields = own(artifacts[j], 'fields');
      if (own(parity, 'surface') === 'mail') put(/** @type {Data} */ (parity), 'surface', normalizeSurfaceId('mail'));
      if (isArray(fields)) apply(sort, fields, [byData(reader)]);
    }
    put(entries, id, surface);
  }
  /** @type {Data} */ const map = {};
  for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) {
    const id = TIER1_SURFACE_IDS[i];
    if (hasOwn(entries, id)) put(map, id, entries[id]);
  }
  return map;
}

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** Whether `value` fits a field of `type`, as binding.js's acceptsFieldValue reads it, on built-ins taken at load.
 * @param {FieldType} type @param {unknown} value */
function accepts(type, value) {
  switch (type) {
    case 'string':
    case 'text': return typeof value === 'string';
    case 'url': return typeof value === 'string' && apply(trim, value, []) === value && !matches(SPACE, value)
      && (matches(LOCAL, value) || (matches(ABSOLUTE, value) && apply(canParse, SavedURL, [value])));
    case 'image': {
      const src = typeof value === 'string' ? value : own(value, 'src'), alt = own(value, 'alt');
      return typeof src === 'string' && apply(trim, src, []).length > 0
        && (alt === undefined || typeof alt === 'string');
    }
    case 'portableDoc': return isArray(own(value, 'blocks'));
    case 'boolean': return typeof value === 'boolean';
    case 'number': return typeof value === 'number' && apply(isFinite, undefined, [value]);
    default: return false;
  }
}

/** @param {unknown} row @param {Reader} reader */
export function bindingKey(row, reader) {
  if (row === null || row === undefined) fail('expected a binding row');
  return canonical([own(row, 'blockId'), own(row, 'field')], reader);
}

/** @param {unknown} section @param {Data} schema @param {unknown} values @param {Reader} reader */
export function inventory(section, schema, values, reader) {
  /** @type {Data} */ const bindings = { __proto__: null };
  const all = /** @type {unknown[]} */ (own(schema, 'fields'));
  /** @type {Data[]} */ const declared = [];
  for (let i = 0; i < all.length; i++) if (isDataRecord(all[i])) append(declared, all[i]);
  const checked = /** @type {DocSchema} */ (/** @type {unknown} */ ({ ...schema, fields: declared }));
  /** @param {unknown} block */
  function visit(block) {
    if (!isDataRecord(block)) return;
    const refs = own(own(block, 'intent'), 'boundFieldRefs');
    /** @type {unknown[]} */ const fields = [];
    /** @type {Record<string, true>} */ const strings = { __proto__: null };
    /** @param {unknown} field */
    const add = (field) => {
      if (typeof field === 'string') {
        if (hasOwn(strings, field)) return;
        put(strings, field, true);
      } else {
        for (let i = 0; i < fields.length; i++) if ((spend(reader, 1), fields[i] === field)) return;
      }
      append(fields, field);
    };
    if (isArray(refs)) for (let i = 0; i < refs.length; i++) add(refs[i]);
    const binding = own(block, 'binding'), bound = own(binding, 'field') ?? null;
    if (binding !== undefined) add(bound);
    for (let f = 0; f < fields.length; f++) {
      const field = fields[f], path = fieldPath(field);
      let entry;
      if (path) for (let i = 0; i < declared.length && entry === undefined; i++) {
        if (own(declared[i], 'name') === field) entry = declared[i];
      }
      let value = path ? values : undefined;
      if (path) for (let i = 0; i < path.length; i++) value = own(value, path[i]);
      const invalid = field === bound && bindingFinding(/** @type {import('../model/types.js').Block} */ (block),
        checked, 'binding');
      let status = 'resolved';
      const type = /** @type {FieldType} */ (own(entry, 'type'));
      if (!entry || invalid || (value != null && !accepts(type, value))) status = 'stale';
      else if (value == null) status = 'missing';
      const fingerprint = hash([field === bound ? binding ?? null : null, entry ?? null, value ?? null], reader);
      const row = { blockId: own(block, 'id') ?? null, field: typeof field === 'string' ? field : null, status,
        fingerprint };
      put(bindings, bindingKey(row, reader), row);
    }
    const children = own(block, 'blocks');
    if (isArray(children)) for (let i = 0; i < children.length; i++) visit(children[i]);
  }
  visit(section);
  const keys = keysOf(bindings);
  sortKeys(reader, keys);
  /** @type {Data[]} */ const rows = [];
  for (let i = 0; i < keys.length; i++) append(rows, bindings[keys[i]]);
  return rows;
}

/** Added, removed and changed keys, each in string order. @param {Data} before @param {Data} after
 * @param {Reader} reader @param {(key: string) => unknown} [id] */
export function changes(before, after, reader, id = (key) => key) {
  /** @type {Record<string, true>} */ const seen = { __proto__: null };
  /** @type {string[]} */ const keys = [];
  const both = [keysOf(before), keysOf(after)];
  for (let s = 0; s < both.length; s++) {
    for (let i = 0; i < both[s].length; i++) {
      if (!hasOwn(seen, both[s][i])) append(keys, both[s][i]);
      put(seen, both[s][i], true);
    }
  }
  sortKeys(reader, keys);
  /** @type {unknown[]} */ const added = [], removed = [], changed = [];
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], was = hasOwn(before, key), is = hasOwn(after, key);
    if (!was) append(added, id(key));
    if (!is) append(removed, id(key));
    if (was && is && canonical(before[key], reader) !== canonical(after[key], reader)) append(changed, id(key));
  }
  return { added, removed, changed };
}

