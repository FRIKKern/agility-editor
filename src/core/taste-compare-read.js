// What taste-compare.js reads from its caller: the Web captures and their projections, each object read once per call
// through one memo shared by both arguments. An object's own keys are listed once and each key is described once: a
// record keeps its own enumerable data, so no getter, setter or Object.prototype member runs or supplies a value; a
// list counts only when its own data `length` is a whole number up to 2^32 - 1 and it holds exactly that many own data
// indexes and nothing else, Symbol keys and accessors included. A revoked or throwing proxy, or a function, reads as
// no object. Each own key listed and every value a copy visits count against MAX_STEPS, a shared object once per
// path, so a chain of shared objects costs what it expands to; a copy cuts a cycle to null. A read past MAX_STEPS or a
// copy past MAX_DEPTH stops the call with a TasteReadError that names the capture. Every built-in is taken at load.

export const apply = Reflect.apply;
const construct = Reflect.construct, ownKeys = Reflect.ownKeys, describe = Object.getOwnPropertyDescriptor;
const define = Object.defineProperty, hasOwn = Object.hasOwn, isInteger = Number.isInteger;
export const isArray = Array.isArray;
const SavedWeakMap = WeakMap, SavedWeakSet = WeakSet, SavedRangeError = RangeError;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
export const MAX_STEPS = 100000;
export const MAX_DEPTH = 64;
const MAX_LENGTH = 0xffffffff;

/** @typedef {{ __proto__?: null, list: boolean, names: string[], values: unknown[] }} Own */
/** @typedef {'read-steps' | 'read-depth'} StopCode */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own | null>, active: WeakSet<object>, steps: number,
 *   stop: StopCode | null, at: string, token: object }} Reads */
/** @typedef {{ code: StopCode, path: string, message: string }} ReadFinding */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Why a comparison stopped reading: a read past MAX_STEPS or a copy past MAX_DEPTH, never a quiet verdict. */
export class TasteReadError extends SavedRangeError {
  /** What stopped the read; a class field is defined, never assigned, so no planted setter runs. @type {ReadFinding} */
  finding;
  /** @param {ReadFinding} finding */
  constructor(finding) {
    super(finding.message);
    put(this, 'name', 'TasteReadError');
    put(this, 'finding', finding);
  }
}

/** Runs `body` with a fresh memo and a stop of its own: what a caller's trap throws, even a stop kept from another
 * call, is never this call's. A stopped read becomes a TasteReadError naming the capture it was reading (`reads.at`,
 * set by the body). @template T @param {(reads: Reads) => T} body @returns {T} */
export function readCall(body) {
  const reads = /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, raw: construct(SavedWeakMap, []),
    active: construct(SavedWeakSet, []), steps: 0, stop: null, at: 'web', token: { __proto__: null } }));
  try {
    return body(reads);
  } catch (error) {
    if (error !== reads.token || reads.stop === null) throw error;
    const code = reads.stop, path = reads.at, message = code === 'read-depth'
      ? `${path} nests deeper than ${MAX_DEPTH} levels` : `${path} takes more than ${MAX_STEPS} reads`;
    throw new TasteReadError({ code, path, message });
  }
}

/** Counts `n` visited values or listed keys of the caller's at once. @param {Reads} reads @param {number} [n] */
function step(reads, n = 1) {
  reads.steps += n;
  if (reads.steps <= MAX_STEPS) return;
  reads.stop = 'read-steps';
  throw reads.token;
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** A list's items by index, or null. Its keys are checked first: every one an index or `length`, `length` once and a
 * data whole number equal to the count of indexes, each index below it. Only then is an item described, once, and
 * placed at its own index, never where its key was listed, so a trap's key order moves nothing.
 * @param {object} value @param {(string | symbol)[]} keys @returns {Own | null} */
function listOf(value, keys) {
  let lengths = 0, indexes = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') return null;
    if (key === 'length') lengths += 1;
    else if (indexOf(key) < 0) return null;
    else indexes += 1;
  }
  if (lengths !== 1) return null;
  const entry = apply(describe, undefined, [value, 'length']);
  if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
  const length = entry.value;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length !== indexes) {
    return null;
  }
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {string} */ (keys[i]);
    if (key !== 'length' && indexOf(key) >= length) return null;
  }
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = /** @type {string} */ (keys[i]);
    if (key === 'length') continue;
    const item = apply(describe, undefined, [value, key]);
    if (item === undefined || !apply(hasOwn, undefined, [item, 'value'])) return null;
    put(values, indexOf(key), item.value);
  }
  for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [values, i])) return null;
  return { __proto__: null, list: true, names: [], values };
}

/** One pass over an object's own keys, all counted before any is described. A trap's throw or a revoked proxy is
 * null. @param {Reads} reads @param {object} value @returns {Own | null} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    step(reads, keys.length);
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
  } catch (error) {
    // This call's own stop passes through; anything a caller's trap throws reads as no object.
    if (error === reads.token) throw error;
    return null;
  }
}

/** The object's own data, read at most once per call; anything else has none. @param {Reads} reads
 * @param {unknown} value @returns {Own | null} */
function rawOf(reads, value) {
  if (value === null || typeof value !== 'object') return null;
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** The record's own value at `key`, one visit; a list or other value has none. @param {Reads} reads
 * @param {unknown} value @param {string} key @returns {unknown} */
export function field(reads, value, key) {
  step(reads);
  const own = rawOf(reads, value);
  if (own === null || own.list) return undefined;
  for (let i = 0; i < own.names.length; i += 1) if (own.names[i] === key) return own.values[i];
  return undefined;
}

/** A deep copy of a value's own data: records with no prototype, exact lists, and a cycle or an unreadable object as
 * null. Each visit counts, so a shared object costs one visit per path to it, and each path gets its own copy.
 * @param {Reads} reads @param {unknown} value @param {number} [depth] @returns {unknown} */
export function copyOf(reads, value, depth = 0) {
  step(reads);
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? null : value;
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
