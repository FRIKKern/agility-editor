// Own-data reads for breakpoint-pack.js. A section, a viewport and a list of packed frames are copied once per call
// into records and lists with no prototype: each (object, key) is asked once, so a shared object answers the same
// each time, no getter runs, no prototype supplies a key, and an accessor, a hole or a proxy whose trap throws (or a
// revoked one) reads as no data, the trap's own error never passed on. Built-ins are taken at load and called through
// the saved Reflect.apply, so a page that replaces one later changes no box.
const { apply, defineProperty, ownKeys, setPrototypeOf } = Reflect;
const describe = Object.getOwnPropertyDescriptor, hasOwn = Object.hasOwn, isArray = Array.isArray;
const toSorted = Array.prototype.toSorted, trimString = String.prototype.trim;
const SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const SavedSet = Set, { has: setHas, add: setAdd } = Set.prototype;
export const SavedTypeError = TypeError, SavedRangeError = RangeError, isSafeInteger = Number.isSafeInteger;
export const MAX_SAFE = Number.MAX_SAFE_INTEGER;
export const { abs, max, min, round } = Math;

/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');
/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => defineProperty(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);
/** The own value at `key` of a value this module made or copied, or undefined; no prototype answers.
 * @param {unknown} value @param {PropertyKey} key @returns {unknown} */
export const at = (value, key) => (isObject(value) && hasOwn(value, key)
  ? /** @type {Record<PropertyKey, unknown>} */ (value)[key] : undefined);
/** `at`, for a line, a width or a count: what is no number is NaN, never coerced. @param {unknown} value
 * @param {PropertyKey} key @returns {number} */
export const num = (value, key) => {
  const found = at(value, key);
  return typeof found === 'number' ? found : NaN;
};
/** A copied list, or an empty one. @param {unknown} value @returns {readonly unknown[]} */
export const listAt = (value) => (isArray(value) ? value : []);
/** @param {string} text @returns {string} */
export const trim = (text) => apply(trimString, text, []);
/** A sorted copy of a list this module made. @param {number[]} list @returns {number[]} */
export const sortedLines = (list) => apply(toSorted, list, [byLine]);
/** @param {number} a @param {number} b */
const byLine = (a, b) => a - b;
/** @param {readonly unknown[]} list @param {unknown} value */
export function among(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}
/** A fresh list with the items of a list this module made or copied. @param {readonly unknown[]} list */
export function listCopy(list) {
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < list.length; i++) push(out, list[i]);
  return out;
}
/** The own string keys of a record this module copied. @param {unknown} value @returns {string[]} */
export function keysOf(value) {
  /** @type {string[]} */ const out = [];
  if (!isObject(value)) return out;
  const keys = ownKeys(value);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key === 'string' && !(isArray(value) && key === 'length')) push(out, key);
  }
  return out;
}

/** @returns {Map<unknown, unknown>} */ export const newMap = () => new SavedMap();
/** @param {Map<unknown, unknown>} map @param {unknown} key @returns {unknown} */
export const mapGetValue = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapSetValue = (map, key, value) => apply(mapSet, map, [key, value]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @returns {boolean} */
export const mapHasValue = (map, key) => apply(mapHas, map, [key]);
/** @returns {Set<unknown>} */ export const newSet = () => new SavedSet();
/** @param {Set<unknown>} set @param {unknown} value @returns {boolean} */
export const setHasValue = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const setAddValue = (set, value) => apply(setAdd, set, [value]);

/** A length an array can hold: a whole number from 0 to 2^32 - 1. @param {unknown} n @returns {n is number} */
const isLength = (n) => isSafeInteger(n) && /** @type {number} */ (n) >= 0 && /** @type {number} */ (n) <= 0xffffffff;

/** `value`'s own enumerable data, copied once per `memo` into records and lists with no prototype. A list keeps its
 * own length and an index it does not hold reads as undefined. A function, an accessor or what a trap refuses is left
 * out; a value a trap makes unreadable is undefined. A cycle is kept as a cycle of copies.
 * @param {unknown} value @param {Map<unknown, unknown>} memo @returns {unknown} */
export function ownCopy(value, memo) {
  if (typeof value === 'function') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (mapHasValue(memo, value)) return mapGetValue(memo, value);
  /** @type {(string | symbol)[]} */ let keys;
  /** @type {object} */ let copy;
  /** @type {PropertyDescriptor[]} */ const entries = [];
  let length = 0, list = false;
  try {
    list = isArray(value);
    keys = ownKeys(value);
    copy = list ? [] : { __proto__: null };
    if (list) setPrototypeOf(copy, null);
    for (let i = 0; i < keys.length; i++) {
      const entry = typeof keys[i] === 'string' ? describe(value, keys[i]) : undefined;
      put(entries, i, entry);
      if (list && keys[i] === 'length' && entry !== undefined && isLength(entry.value)) length = entry.value;
    }
  } catch {
    mapSetValue(memo, value, undefined);
    return undefined;
  }
  mapSetValue(memo, value, copy);
  if (isArray(copy)) copy.length = length;
  for (let i = 0; i < keys.length; i++) {
    const entry = entries[i];
    if (entry === undefined || entry.enumerable !== true || !hasOwn(entry, 'value')) continue;
    if (list && keys[i] === 'length') continue;
    const kept = ownCopy(entry.value, memo);
    if (kept !== undefined || entry.value === undefined) put(copy, keys[i], kept);
  }
  return copy;
}
