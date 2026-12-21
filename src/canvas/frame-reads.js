// How frames.js reads a section: own enumerable data only, as model/place.js reads it. A getter never runs, an
// inherited, hidden or symbol key is no value, each (object, key) and each key list is read once per call, and a
// proxy trap that throws or a revoked proxy holds nothing and throws nothing. No member a page could replace on a
// prototype or a global is leaned on: each is taken once, at load.

/** @typedef {{ value: unknown, enumerable: boolean } | null} Entry */
/** @typedef {{ d: Map<object, Map<string, Entry>>, k: Map<object, string[]> }} Reads */

const SavedMap = Map;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const defineProperty = Object.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isFiniteNumber = Number.isFinite, isSafeInteger = Number.isSafeInteger, sort = Array.prototype.sort;
const ascending = (/** @type {number} */ a, /** @type {number} */ b) => a - b;

/** A fresh per-call cache. @returns {Reads} */
export const fresh = () => /** @type {Reads} */ ({ __proto__: null, d: new SavedMap(), k: new SavedMap() });

/** An object that is no list; a revoked proxy is none. @param {unknown} value @returns {value is object} */
export function isRecord(value) {
  try {
    return value !== null && typeof value === 'object' && !isArray(value);
  } catch {
    return false;
  }
}

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
function isList(value) {
  try {
    return isArray(value);
  } catch {
    return false;
  }
}

/** Sets key past any setter. @param {object} on @param {string | number} key @param {unknown} value */
export function put(on, key, value) {
  defineProperty(on, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value, enumerable: true,
    writable: true, configurable: true }));
}

/** The own data property `k` of `value`, described now; null for none, an accessor or a trap that throws.
 * @param {object} value @param {string} k @returns {Entry} */
function read(value, k) {
  try {
    const entry = describe(value, k);
    return entry !== undefined && hasOwn(entry, 'value')
      ? /** @type {Entry} */ ({ __proto__: null, value: entry.value, enumerable: entry.enumerable === true }) : null;
  } catch {
    return null;
  }
}

/** A record's own data property (any object's when `any`), described once per call (once now, when `reads` is
 * null); else null. @param {Reads | null} reads @param {unknown} value @param {unknown} key @param {boolean} [any]
 * @returns {Entry} */
export function slot(reads, value, key, any = false) {
  if (!(any ? value !== null && typeof value === 'object' : isRecord(value))) return null;
  if (typeof key !== 'string' && typeof key !== 'number') return null;
  const k = '' + key;
  if (reads === null) return read(/** @type {object} */ (value), k);
  let seen = apply(mapGet, reads.d, [value]);
  if (seen === undefined) apply(mapSet, reads.d, [value, seen = new SavedMap()]);
  if (apply(mapHas, seen, [k])) return apply(mapGet, seen, [k]);
  const found = read(/** @type {object} */ (value), k);
  apply(mapSet, seen, [k, found]);
  return found;
}

/** An own enumerable data value. @param {Reads | null} reads @param {unknown} value @param {unknown} key
 * @param {boolean} [any] */
export function own(reads, value, key, any = false) {
  const entry = slot(reads, value, key, any);
  return entry !== null && entry.enumerable ? entry.value : undefined;
}

/** A record's (or a list's, when `any`) own string keys, listed once per call; none for a trap that throws.
 * @param {Reads} reads @param {unknown} value @param {boolean} [any] @returns {string[]} */
export function keysOf(reads, value, any = false) {
  if (!(any ? isList(value) : isRecord(value))) return [];
  let keys = apply(mapGet, reads.k, [value]);
  if (keys !== undefined) return keys;
  keys = [];
  try {
    const all = ownKeys(/** @type {object} */ (value));
    for (let i = 0; i < all.length; i++) if (typeof all[i] === 'string') put(keys, keys.length, all[i]);
  } catch {
    keys = [];
  }
  apply(mapSet, reads.k, [value, keys]);
  return keys;
}

/** A list's own length when a safe integer from 0 to 2^32 - 1, else -1. @param {Reads} reads @param {unknown} list */
function lengthOf(reads, list) {
  const length = isList(list) ? slot(reads, list, 'length', true)?.value : -1;
  return typeof length === 'number' && isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** compact-policy.js itemsOf through the cache: own data items below the own length, in index order. Only the keys
 * a list owns are walked, so a sparse list with a huge length costs what it holds.
 * @param {Reads} reads @param {unknown} list @returns {unknown[]} */
export function itemsOf(reads, list) {
  const length = lengthOf(reads, list), keys = length > 0 ? keysOf(reads, list, true) : [];
  /** @type {number[]} */ const at = [];
  /** @type {unknown[]} */ const items = [];
  let sorted = true;
  for (let i = 0; i < keys.length; i++) {
    const index = +keys[i];
    if (!isSafeInteger(index) || index < 0 || index >= length || '' + index !== keys[i]) continue;
    if (at.length > 0 && at[at.length - 1] > index) sorted = false;
    put(at, at.length, index);
  }
  // An array lists its indices in order. A proxy may not: the saved sort keeps that O(n log n), never O(n^2).
  if (!sorted) apply(sort, at, [ascending]);
  for (let i = 0; i < at.length; i++) {
    const item = own(reads, list, at[i], true);
    if (item !== undefined) put(items, items.length, item);
  }
  return items;
}

/** compact-policy.js numbersOf through the cache: a copy of `size` own numbers (finite when `finite`), else
 * undefined. @param {Reads} reads @param {unknown} list @param {number} size @param {boolean} finite */
export function numbersOf(reads, list, size, finite) {
  if (lengthOf(reads, list) !== size) return undefined;
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < size; i++) {
    const n = own(reads, list, i, true);
    if (typeof n !== 'number' || (finite && !isFiniteNumber(n))) return undefined;
    put(out, i, n);
  }
  return out;
}
