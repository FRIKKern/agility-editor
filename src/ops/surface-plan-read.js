// What surface-plan.js reads from its caller: the document, the options and every option, each object read once per
// call through one memo shared by every argument. An object's own keys are listed once and counted against the call's
// budget before any of them is described; then every own key is described, string and Symbol, enumerable or not, and
// a list's `length` too. A record keeps its own enumerable string-keyed data, so no getter, setter or prototype
// member runs or supplies a value; a list counts only when it holds its own data `length`, a whole number up to
// 2^32 - 1, and exactly that many own data indexes and nothing else. A revoked or throwing proxy reads as no object,
// and that failure is kept in the memo, so a second visit asks no trap again. The memo is checked before anything
// else, so an object read once, then revoked, reads the same at every later visit. A copy charges one visit per path,
// so a shared object costs what it expands to, and cuts a cycle to null. A read past MAX_STEPS or a copy past
// MAX_DEPTH stops the call with the argument it was reading. Every built-in is taken at load.

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
export const MAX_STEPS = 100000;
export const MAX_DEPTH = 64;
const MAX_LENGTH = 0xffffffff;

/** @typedef {{ __proto__?: null, list: boolean, names: string[], values: unknown[] }} Own */
/** @typedef {'read-steps' | 'read-depth'} StopCode */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own | null>, active: WeakSet<object>, steps: number,
 *   stop: StopCode | null, at: string, token: object }} Reads */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Appends `value` to our own list by definition. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** Whether `error` is this call's own stop: a token made for the call alone and never handed to caller code, so a
 * trap that throws what another call's `charge` threw is refused as any other trap is. @param {unknown} error
 * @param {Reads} reads */
export const isStop = (error, reads) => error === reads.token && reads.stop !== null;

/** A fresh per-call memo; nothing in it is shared with any other call. @returns {Reads} */
export function newReads() {
  const reads = { __proto__: null, raw: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []), steps: 0,
    stop: null, at: 'options', token: { __proto__: null } };
  return /** @type {Reads} */ (/** @type {unknown} */ (reads));
}

/** Counts `count` reads against the call's budget; past MAX_STEPS the call stops. @param {Reads} reads
 * @param {number} [count] */
export function charge(reads, count = 1) {
  reads.steps += count;
  if (reads.steps <= MAX_STEPS) return;
  reads.stop = 'read-steps';
  throw reads.token;
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** A list's items by index, every own key described once; null unless every key is an own data index below `length`
 * or `length` itself, and the indexes number exactly `length`. @param {object} value
 * @param {(string | symbol)[]} keys @param {number} count @returns {Own | null} */
function listOf(value, keys, count) {
  /** @type {unknown[]} */ const values = [];
  /** @type {unknown} */ let length;
  let sawLength = false, indexes = 0, exact = true;
  for (let i = 0; i < count; i += 1) {
    const key = keys[i];
    const entry = apply(describe, undefined, [value, key]);
    if (typeof key !== 'string' || entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) {
      exact = false;
      continue;
    }
    if (key === 'length') {
      length = entry.value;
      sawLength = true;
      continue;
    }
    const index = indexOf(key);
    if (index < 0) exact = false;
    else {
      put(values, index, entry.value);
      indexes += 1;
    }
  }
  if (!exact || !sawLength || typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0
    || length > MAX_LENGTH || count !== length + 1 || indexes !== length) return null;
  for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [values, i])) return null;
  return { __proto__: null, list: true, names: [], values };
}

/** One pass over an object's own keys: their count is charged before any is described, so a key list past the
 * budget stops before a descriptor trap runs. A trap's throw, a revoked proxy or a lying list is null.
 * @param {Reads} reads @param {object} value @returns {Own | null} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    const count = keys.length;
    charge(reads, count + 1);
    if (list) return listOf(value, keys, count);
    /** @type {string[]} */ const names = [];
    /** @type {unknown[]} */ const values = [];
    for (let i = 0; i < count; i += 1) {
      const key = keys[i];
      const entry = apply(describe, undefined, [value, key]);
      if (typeof key === 'string' && entry !== undefined && entry.enumerable === true
        && apply(hasOwn, undefined, [entry, 'value'])) {
        append(names, key);
        append(values, entry.value);
      }
    }
    return { __proto__: null, list: false, names, values };
  } catch (error) {
    // Our own stop passes through; anything a caller's trap throws reads as no object.
    if (isStop(error, reads)) throw error;
    return null;
  }
}

/** The object's own data, read at most once per call: the memo, failures included, is asked before anything else. A
 * function is no record, refused before any of its keys or properties is read.
 * @param {Reads} reads @param {unknown} value @returns {Own | null} */
export function rawOf(reads, value) {
  if (value === null || typeof value !== 'object') return null;
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** The record's own value at `key`, one visit even when it has none. @param {Reads} reads @param {unknown} value
 * @param {string} key @returns {unknown} */
export function field(reads, value, key) {
  charge(reads);
  const own = rawOf(reads, value);
  if (own === null || own.list) return undefined;
  for (let i = 0; i < own.names.length; i += 1) if (own.names[i] === key) return own.values[i];
  return undefined;
}

/** A deep copy of a value's own data: records with no prototype, exact lists, a function, a cycle or an unreadable
 * object as null. Every visit counts, a primitive's too, so a shared object costs one visit per path to it.
 * @param {Reads} reads @param {unknown} value @param {number} [depth] @returns {unknown} */
export function copyOf(reads, value, depth = 0) {
  charge(reads);
  if (typeof value === 'function') return null;
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) {
    reads.stop = 'read-depth';
    throw reads.token;
  }
  if (apply(setHas, reads.active, [value])) return null;
  const own = rawOf(reads, value);
  if (own === null) return null;
  apply(setAdd, reads.active, [value]);
  const copy = own.list ? [] : { __proto__: null };
  for (let i = 0; i < own.values.length; i += 1) {
    put(copy, own.list ? i : own.names[i], copyOf(reads, own.values[i], depth + 1));
  }
  apply(setDelete, reads.active, [value]);
  return copy;
}

/** Whether a copied value is a record: our copies are lists or records with no prototype. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRec = (value) => value !== null && typeof value === 'object' && !apply(isArray, undefined, [value]);

/** Whether a copied value is a list. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);

/** A copied record's own value at `key`, one visit; anything else has none. @param {Reads} reads
 * @param {unknown} value @param {string} key @returns {unknown} */
export function own(reads, value, key) {
  charge(reads);
  return isRec(value) && apply(hasOwn, undefined, [value, key]) ? value[key] : undefined;
}

/** A fresh, sorted copy of our own list, every comparison one visit; a merge sort, so a long list costs n log n.
 * @template T @param {Reads} reads @param {T[]} list @param {(a: T, b: T) => boolean} before @returns {T[]} */
export function sorted(reads, list, before) {
  /** @type {T[]} */ let from = [];
  for (let i = 0; i < list.length; i += 1) put(from, i, list[i]);
  for (let width = 1; width < from.length; width *= 2) {
    /** @type {T[]} */ const into = [];
    for (let start = 0; start < from.length; start += 2 * width) {
      let a = start, b = start + width;
      const mid = b < from.length ? b : from.length, end = b + width < from.length ? b + width : from.length;
      while (a < mid || b < end) {
        if (a < mid && b < end) charge(reads);
        const takeA = b >= end || (a < mid && !before(from[b], from[a]));
        append(into, takeA ? from[a++] : from[b++]);
      }
    }
    from = into;
  }
  return from;
}
