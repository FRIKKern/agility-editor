// The small parts conflict-merge.js builds a merge from, each over its own detached copies, never a caller's object.
// Every built-in is taken here at load and called through the saved Reflect.apply; loops are indexed, no array is
// spread, destructured or iterated, and results are defined, never assigned or pushed, so a replaced prototype member,
// Symbol.iterator or planted setter decides nothing.

import { has, put } from './conflict-merge-read.js';

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const freeze = OBJECT.freeze, isFrozen = OBJECT.isFrozen, isArray = GLOBAL.Array.isArray;
const charCodeAt = GLOBAL.String.prototype.charCodeAt, slice = GLOBAL.String.prototype.slice;
const trim = GLOBAL.String.prototype.trim, SavedTypeError = GLOBAL.TypeError;

export { has, put };

/** @param {string} path @param {string} message @returns {never} */
export function refuse(path, message) {
  throw construct(SavedTypeError, [`${path}: ${message}`]);
}

/** @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && typeof value === 'object';
/** A record of a copy: an object that is not a list. @param {unknown} value @returns {value is Record<string, unknown>}
 */
export const isRecordCopy = (value) => isObject(value) && !isList(value);

/** Appends `value` as plain data. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** An own data value of a copy, or undefined. @param {unknown} record @param {string} key @returns {unknown} */
export function own(record, key) {
  if (!isObject(record)) return undefined;
  const slot = apply(describe, undefined, [record, key]);
  return slot !== undefined && has(slot, 'value') ? slot.value : undefined;
}

/** @param {unknown} value @returns {value is string} */
export const named = (value) => typeof value === 'string' && value.length > 0 && apply(trim, value, []) === value;

/** A copy's own enumerable string keys, as Object.keys gives them: a list's indexes, a record's names.
 * @param {unknown} value @returns {string[]} */
export function keysOf(value) {
  /** @type {string[]} */ const keys = [];
  if (!isObject(value)) return keys;
  const all = apply(ownKeys, undefined, [value]), list = isList(value);
  for (let i = 0; i < all.length; i++) {
    const key = all[i];
    if (typeof key !== 'string' || (list && key === 'length')) continue;
    const slot = apply(describe, undefined, [value, key]);
    if (slot !== undefined && slot.enumerable === true) append(keys, key);
  }
  return keys;
}

/** A set of strings: a record with no prototype, so '__proto__' or 'constructor' is a plain name too.
 * @returns {Record<string, true>} */
export const stringSet = () => /** @type {Record<string, true>} */ ({ __proto__: null });
/** @param {Record<string, true>} set @param {string} key */
export const add = (set, key) => put(set, key, true);

/** Deep equality of two copies: equal primitives, or two lists or two records with the same keys and equal values.
 * @param {unknown} a @param {unknown} b @returns {boolean} */
export function equal(a, b) {
  if (a === b) return true;
  const lists = isList(a) && isList(b), records = isRecordCopy(a) && isRecordCopy(b);
  if (!lists && !records) return false;
  const keys = keysOf(a);
  if (keys.length !== keysOf(b).length) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (!has(/** @type {object} */ (b), key) || !equal(own(a, key), own(b, key))) return false;
  }
  return true;
}

/** Freezes a copy and everything in it, skipping what is frozen already. @param {unknown} value */
export function deepFreeze(value) {
  if (!isObject(value) || apply(isFrozen, undefined, [value])) return;
  const keys = keysOf(value);
  for (let i = 0; i < keys.length; i++) deepFreeze(own(value, keys[i]));
  apply(freeze, undefined, [value]);
}

/** A JSON Pointer of the path: '~' as '~0' and '/' as '~1' in each key. @param {string[]} path */
export function pointer(path) {
  let out = '';
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    out += '/';
    for (let j = 0; j < key.length; j++) {
      const c = apply(charCodeAt, key, [j]);
      out += c === 126 ? '~0' : c === 47 ? '~1' : apply(slice, key, [j, j + 1]);
    }
  }
  return out;
}

/** The keys from `from` on, joined by '.'. @param {string[]} path @param {number} from */
export function joined(path, from) {
  let out = '';
  for (let i = from; i < path.length; i++) out += i > from ? `.${path[i]}` : path[i];
  return out;
}

/** The path with `key` after it, a new list. @param {string[]} path @param {string} key @returns {string[]} */
export function child(path, key) {
  /** @type {string[]} */ const next = [];
  for (let i = 0; i < path.length; i++) append(next, path[i]);
  append(next, key);
  return next;
}
