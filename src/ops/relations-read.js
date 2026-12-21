// What relations.js reads from its caller: the section, the frame and the options, each object read once per call
// through one memo shared by every argument. An object's own keys are listed once and each key is described once:
// a record keeps its own enumerable data, so no getter, setter or Object.prototype member runs or supplies a value; a
// list counts only when its own data `length` is a whole number up to 2^32 - 1 and it holds exactly that many own
// data indexes and nothing else, Symbol keys and accessors included. A revoked or throwing proxy reads as no object.
// The memo keeps the raw read; each own key it lists and every value a read visits count against MAX_STEPS, a shared
// object once per path, so a chain of shared objects costs what it expands to, and a copy cuts a cycle to null. A
// read past MAX_STEPS, even inside one object's keys, or a copy past MAX_DEPTH, stops the call with a
// RelationsReadError that names it. Every built-in is taken at load.

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
const SavedRangeError = RangeError;
export const MAX_STEPS = 100000;
export const MAX_DEPTH = 64;
const MAX_LENGTH = 0xffffffff;

/** @typedef {{ __proto__?: null, list: boolean, names: string[], values: unknown[] }} Own */
/** @typedef {'read-steps' | 'read-depth'} StopCode */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own | null>, active: WeakSet<object>, steps: number,
 *   stop: StopCode | null, at: string }} Reads */
/** @typedef {{ code: StopCode, path: string, message: string }} ReadFinding */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Why a call stopped reading: a read past MAX_STEPS or a copy past MAX_DEPTH, never a quiet empty answer. */
export class RelationsReadError extends SavedRangeError {
  /** What stopped the read; a class field is defined, never assigned, so no planted setter runs. @type {ReadFinding} */
  finding;
  /** @param {ReadFinding} finding */
  constructor(finding) {
    super(finding.message);
    put(this, 'name', 'RelationsReadError');
    put(this, 'finding', finding);
  }
}

// Thrown by our own reads alone and caught by identity in `readCall`; a caller's trap never throws past `ownOf`.
const STOP = { __proto__: null };

/** A fresh per-call memo. @returns {Reads} */
export function newReads() {
  const reads = { __proto__: null, raw: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []), steps: 0,
    stop: null, at: 'section' };
  return /** @type {Reads} */ (/** @type {unknown} */ (reads));
}

/** Runs `body` with a fresh memo; a stopped read becomes a RelationsReadError naming the argument it was reading
 * (`reads.at`, set by the body). @template T @param {(reads: Reads) => T} body @returns {T} */
export function readCall(body) {
  const reads = newReads();
  try {
    return body(reads);
  } catch (error) {
    if (error !== STOP || reads.stop === null) throw error;
    const code = reads.stop, path = reads.at, message = code === 'read-depth'
      ? `${path} nests deeper than ${MAX_DEPTH} levels` : `${path} takes more than ${MAX_STEPS} reads`;
    throw new RelationsReadError({ code, path, message });
  }
}

/** Counts one visited value of the caller's. @param {Reads} reads */
function step(reads) {
  reads.steps += 1;
  if (reads.steps <= MAX_STEPS) return;
  reads.stop = 'read-steps';
  throw STOP;
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** A list's items by index, each own key described once and counted as a visit; null unless every key is an index
 * below `length` or `length` itself, and the indexes number exactly `length`. @param {Reads} reads
 * @param {object} value @param {(string | symbol)[]} keys @returns {Own | null} */
function listOf(reads, value, keys) {
  /** @type {unknown[]} */ const values = [];
  /** @type {unknown} */ let length;
  let sawLength = false, indexes = 0;
  for (let i = 0; i < keys.length; i += 1) {
    step(reads);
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
    put(values, index, entry.value);
    indexes += 1;
  }
  if (!sawLength || typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0
    || length > MAX_LENGTH || keys.length !== length + 1 || indexes !== length) return null;
  for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [values, i])) return null;
  return { __proto__: null, list: true, names: [], values };
}

/** One pass over an object's own keys, each described once and counted as a visit, so a read past MAX_STEPS stops
 * before it ends. A trap's throw, a revoked proxy or a lying list is null. @param {Reads} reads @param {object} value
 * @returns {Own | null} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    if (list) return listOf(reads, value, keys);
    /** @type {string[]} */ const names = [];
    /** @type {unknown[]} */ const values = [];
    for (let i = 0; i < keys.length; i += 1) {
      step(reads);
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
    // Our own stop passes through; anything a caller's trap throws reads as no object.
    if (error === STOP) throw error;
    return null;
  }
}

/** The object's own data, read at most once per call; anything else has none. @param {Reads} reads
 * @param {unknown} value @returns {Own | null} */
function rawOf(reads, value) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** The record's own key names, in its own order; a list or other value has none. @param {Reads} reads
 * @param {unknown} value @returns {string[]} */
export function namesOf(reads, value) {
  const own = rawOf(reads, value);
  /** @type {string[]} */ const out = [];
  for (let i = 0; own !== null && !own.list && i < own.names.length; i += 1) put(out, i, own.names[i]);
  return out;
}

/** Whether the record holds `key` as own data. @param {Reads} reads @param {unknown} value @param {string} key */
export function has(reads, value, key) {
  const own = rawOf(reads, value);
  if (own === null || own.list) return false;
  for (let i = 0; i < own.names.length; i += 1) if (own.names[i] === key) return true;
  return false;
}

/** The record's own value at `key`, one visit; a list or other value has none. @param {Reads} reads
 * @param {unknown} value @param {string} key @returns {unknown} */
export function field(reads, value, key) {
  const own = rawOf(reads, value);
  if (own === null || own.list) return undefined;
  for (let i = 0; i < own.names.length; i += 1) {
    if (own.names[i] !== key) continue;
    step(reads);
    return own.values[i];
  }
  return undefined;
}

/** A fresh list of the list's items, one visit each; null for anything that is no exact list. @param {Reads} reads
 * @param {unknown} value @returns {unknown[] | null} */
export function items(reads, value) {
  const own = rawOf(reads, value);
  if (own === null || !own.list) return null;
  /** @type {unknown[]} */ const out = [];
  for (let i = 0; i < own.values.length; i += 1) {
    step(reads);
    put(out, i, own.values[i]);
  }
  return out;
}

/** A deep copy of a value's own data: records with no prototype, exact lists, a cycle or an unreadable object as
 * null. Each visit counts, so a shared object costs one visit per path to it. @param {Reads} reads
 * @param {unknown} value @param {number} [depth] @returns {unknown} */
export function copyOf(reads, value, depth = 0) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  if (depth >= MAX_DEPTH) {
    reads.stop = 'read-depth';
    throw STOP;
  }
  if (apply(setHas, reads.active, [value])) return null;
  const own = rawOf(reads, value);
  if (own === null) return null;
  apply(setAdd, reads.active, [value]);
  const copy = own.list ? [] : { __proto__: null };
  for (let i = 0; i < own.values.length; i += 1) {
    step(reads);
    put(copy, own.list ? i : own.names[i], copyOf(reads, own.values[i], depth + 1));
  }
  apply(setDelete, reads.active, [value]);
  return copy;
}
