// What the accessibility audit reads from its caller: the view and the options, each object described once per call
// into a copy of its own enumerable data. A record copies to one with no prototype, so a key it lacks never comes from
// Object.prototype; a list copies only when its own data `length` is a whole number up to 2^32 - 1 and it holds
// exactly that many own data indexes and nothing else. No getter, setter or prototype member runs or supplies a
// value, and a revoked or throwing proxy, a lying list, a cycle, or a chain past MAX_DEPTH copies as null. Each object
// is read once per call; a whole copy (nothing in it cut) is reused wherever its height fits under MAX_DEPTH, and a
// cut one only at the depth it was made, so a cut never reaches a shallower path. Every built-in is taken at load.

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
export const MAX_DEPTH = 64;
const MAX_LENGTH = 0xffffffff;

/** @typedef {{ __proto__?: null, copy: unknown, height: number, whole: boolean }} Copy */
/** @typedef {{ raw: WeakMap<object, Own | null>, whole: WeakMap<object, Copy>,
 *   cut: WeakMap<object, Record<number, Copy>>, active: WeakSet<object> }} Reads */
/** @typedef {{ __proto__?: null, list: boolean, names: (string | number)[], values: unknown[] }} Own */

/** What a cycle or a chain too deep copies as. @type {Copy} */
const CUT = { __proto__: null, copy: null, height: 0, whole: false };
/** What an unreadable object copies as, wherever it is. @type {Copy} */
const NONE = { __proto__: null, copy: null, height: 0, whole: true };

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Array.isArray, taken at load; a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** An object that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A fresh per-call memo. @returns {Reads} */
export function newReads() {
  const reads = { __proto__: null, raw: construct(SavedWeakMap, []), whole: construct(SavedWeakMap, []),
    cut: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []) };
  return /** @type {Reads} */ (/** @type {unknown} */ (reads));
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** A list's own items, each own key described once; null unless every key is an index below `length` or `length`
 * itself, and the indexes number exactly `length`. @param {object} value @param {(string | symbol)[]} keys
 * @returns {Own | null} */
function listOf(value, keys) {
  /** @type {number[]} */ const names = [];
  /** @type {unknown[]} */ const values = [];
  /** @type {unknown} */ let length;
  let sawLength = false;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') return null;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
    if (key === 'length') {
      length = entry.value;
      sawLength = true;
      continue;
    }
    const index = indexOf(key);
    if (index < 0) return null;
    put(names, names.length, index);
    put(values, values.length, entry.value);
  }
  if (!sawLength || typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0
    || length > MAX_LENGTH || keys.length !== length + 1 || names.length !== length) return null;
  for (let i = 0; i < names.length; i += 1) if (names[i] >= length) return null;
  return { __proto__: null, list: true, names, values };
}

/** One pass over an object's own keys, each described once: a record keeps its own enumerable string-keyed data.
 * A trap's throw, a revoked proxy or a lying list is null. @param {object} value @returns {Own | null} */
function ownOf(value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    if (list) return listOf(value, keys);
    /** @type {string[]} */ const names = [];
    /** @type {unknown[]} */ const values = [];
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [value, key]);
      if (entry !== undefined && entry.enumerable === true && apply(hasOwn, undefined, [entry, 'value'])) {
        put(names, names.length, key);
        put(values, values.length, entry.value);
      }
    }
    return { __proto__: null, list: false, names, values };
  } catch {
    return null;
  }
}

/** The object's own data, read at most once per call. @param {Reads} reads @param {object} value */
function rawOf(reads, value) {
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** A deep copy of a value's own data at `depth`, with its height and whether nothing in it was cut. An object on
 * the current path (a cycle) or at MAX_DEPTH is cut to null; a whole copy is reused where it fits, a cut one only
 * at its own depth. @param {Reads} reads @param {unknown} value @param {number} depth @returns {Copy} */
function copyAt(reads, value, depth) {
  if (value === null || typeof value !== 'object') return { __proto__: null, copy: value, height: 0, whole: true };
  if (depth >= MAX_DEPTH || apply(setHas, reads.active, [value])) return CUT;
  const known = apply(mapGet, reads.whole, [value]);
  if (known !== undefined && depth + known.height <= MAX_DEPTH) return known;
  let atDepth = apply(mapGet, reads.cut, [value]);
  if (atDepth !== undefined && apply(hasOwn, undefined, [atDepth, depth])) return atDepth[depth];
  const own = rawOf(reads, value);
  if (own === null) return NONE;
  apply(setAdd, reads.active, [value]);
  const copy = own.list ? [] : { __proto__: null };
  let height = 0, whole = true;
  for (let i = 0; i < own.names.length; i += 1) {
    const child = copyAt(reads, own.values[i], depth + 1);
    put(copy, own.names[i], child.copy);
    if (child.height > height) height = child.height;
    if (!child.whole) whole = false;
  }
  apply(setDelete, reads.active, [value]);
  /** @type {Copy} */ const done = { __proto__: null, copy, height: height + 1, whole };
  if (whole) apply(mapSet, reads.whole, [value, done]);
  else {
    if (atDepth === undefined) apply(mapSet, reads.cut, [value, atDepth = { __proto__: null }]);
    put(atDepth, depth, done);
  }
  return done;
}

/** The value's own data as a copy, read in this call's memo. @param {Reads} reads @param {unknown} value */
export const copyOf = (reads, value) => copyAt(reads, value, 0).copy;

/** The copy's own value at `key`; a list or any other value has none. @param {unknown} value @param {string} key */
export const field = (value, key) => isRecord(value) && apply(hasOwn, undefined, [value, key]) ? value[key] : undefined;
