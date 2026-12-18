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
 *   stop: StopCode | null, at: string }} Reads */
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

// Thrown by our own reads alone and caught by identity in `readCall`; a caller's trap never throws past `ownOf`.
const STOP = { __proto__: null };

/** Runs `body` with a fresh memo; a stopped read becomes a TasteReadError naming the capture it was reading
 * (`reads.at`, set by the body). @template T @param {(reads: Reads) => T} body @returns {T} */
export function readCall(body) {
  const reads = /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null,
    raw: construct(SavedWeakMap, []), active: construct(SavedWeakSet, []), steps: 0, stop: null, at: 'web' }));
  try {
    return body(reads);
  } catch (error) {
    if (error !== STOP || reads.stop === null) throw error;
    const code = reads.stop, path = reads.at, message = code === 'read-depth'
      ? `${path} nests deeper than ${MAX_DEPTH} levels` : `${path} takes more than ${MAX_STEPS} reads`;
    throw new TasteReadError({ code, path, message });
  }
}

/** Counts one visited value or listed key of the caller's. @param {Reads} reads */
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

/** One pass over an object's own keys, each counted and then described once. A list is null unless every key is an
 * index below its data `length` or `length` itself and the indexes number exactly `length`; a trap's throw or a
 * revoked proxy is null. @param {Reads} reads @param {object} value @returns {Own | null} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    /** @type {string[]} */ const names = [];
    /** @type {unknown[]} */ const values = [];
    /** @type {unknown} */ let length;
    let sawLength = false, indexes = 0;
    for (let i = 0; i < keys.length; i += 1) {
      step(reads);
      const key = keys[i];
      if (typeof key !== 'string') {
        if (list) return null;
        continue;
      }
      const entry = apply(describe, undefined, [value, key]);
      const data = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);
      if (!list) {
        if (data && entry.enumerable === true) {
          put(names, names.length, key);
          put(values, values.length, entry.value);
        }
        continue;
      }
      if (!data) return null;
      if (key === 'length') {
        length = entry.value;
        sawLength = true;
        continue;
      }
      // Each item goes at its own index, never at the place its key was listed, so a trap's key order moves nothing.
      const index = indexOf(key);
      if (index < 0) return null;
      put(values, index, entry.value);
      indexes += 1;
    }
    if (!list) return { __proto__: null, list: false, names, values };
    if (!sawLength || typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0
      || length > MAX_LENGTH || keys.length !== length + 1 || indexes !== length) return null;
    for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [values, i])) return null;
    return { __proto__: null, list: true, names, values };
  } catch (error) {
    // Our own stop passes through; anything a caller's trap throws reads as no object.
    if (error === STOP) throw error;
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
    throw STOP;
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
