// What web-snapshot.js reads from its caller: the section and the metrics, each object read once per call through
// one memo shared by both arguments. An object's own keys are listed once and each key is described once: a record
// keeps its own enumerable data, so no getter, setter or Object.prototype member runs or supplies a value; a list
// counts only when its own data `length` is a whole number up to 2^32 - 1 and it holds exactly that many own data
// indexes and nothing else, Symbol keys and accessors included. A revoked or throwing proxy reads as no object.
// Every argument, every value a read visits and every own key it lists count against MAX_STEPS, a shared object once
// per path, so a chain of shared objects costs what it expands to; a copy cuts a cycle to null. A read past MAX_STEPS
// or a copy past MAX_DEPTH stops the call with a WebSnapshotReadError that names it. Every built-in is taken at load.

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
 *   stop: StopCode | null, token: object, at: string }} Reads */
/** @typedef {{ code: StopCode, path: string, message: string }} ReadFinding */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Why a call stopped reading: a read past MAX_STEPS or a copy past MAX_DEPTH, never a quiet empty answer. */
export class WebSnapshotReadError extends SavedRangeError {
  /** What stopped the read; a class field is defined, never assigned, so no planted setter runs. @type {ReadFinding} */
  finding;
  /** @param {ReadFinding} finding */
  constructor(finding) {
    super(finding.message);
    put(this, 'name', 'WebSnapshotReadError');
    put(this, 'finding', finding);
  }
}

/** Stops the call: throws the call's own token, which only `readArguments` catches, by identity, and a caller's
 * trap never throws past `ownOf`. @param {Reads} reads @param {StopCode} code @returns {never} */
function stop(reads, code) {
  reads.stop = code;
  throw reads.token;
}

/** Counts `count` visits or keys of the caller's. @param {Reads} reads @param {number} [count] */
function step(reads, count = 1) {
  reads.steps += count;
  if (reads.steps > MAX_STEPS) stop(reads, 'read-steps');
}

/** An own key's index when it is one written the way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** A list's items by index. Every key is counted first and checked to be `length` or an index below it, and
 * `length` is described and checked before any item is: null unless the keys are `length` and exactly `length`
 * indexes, each own data. @param {Reads} reads @param {object} value @param {(string | symbol)[]} keys
 * @returns {Own | null} */
function listOf(reads, value, keys) {
  step(reads, keys.length);
  let sawLength = false;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') return null;
    if (key === 'length') sawLength = true;
    else if (indexOf(key) < 0) return null;
  }
  if (!sawLength) return null;
  const entry = apply(describe, undefined, [value, 'length']);
  if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) return null;
  const length = entry.value;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH
    || keys.length !== length + 1) return null;
  // Every key is a string by now; own keys are distinct, so `length` indexes below `length` are each index once.
  const names = /** @type {string[]} */ (keys);
  for (let i = 0; i < names.length; i += 1) if (names[i] !== 'length' && indexOf(names[i]) >= length) return null;
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < names.length; i += 1) {
    const key = names[i];
    if (key === 'length') continue;
    const item = apply(describe, undefined, [value, key]);
    if (item === undefined || !apply(hasOwn, undefined, [item, 'value'])) return null;
    put(values, indexOf(key), item.value);
  }
  return { __proto__: null, list: true, names: [], values };
}

/** One pass over an object's own keys, each counted before it is described, so a read past MAX_STEPS stops before
 * it ends. A trap's throw, a revoked proxy or a lying list is null. @param {Reads} reads @param {object} value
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
    if (error === reads.token) throw error;
    return null;
  }
}

/** The object's own data, read at most once per call; anything else has none. @param {Reads} reads
 * @param {object} value @returns {Own | null} */
function rawOf(reads, value) {
  if (apply(mapHas, reads.raw, [value])) return apply(mapGet, reads.raw, [value]);
  const own = ownOf(reads, value);
  apply(mapSet, reads.raw, [value, own]);
  return own;
}

/** A deep copy of a value's own data: records with no prototype, exact lists, a cycle or an unreadable object as
 * null. The caller counts the visit; each value inside counts once per path. @param {Reads} reads
 * @param {unknown} value @param {number} depth @returns {unknown} */
function copyOf(reads, value, depth) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  if (depth >= MAX_DEPTH) stop(reads, 'read-depth');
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

/** A fresh per-call memo and budget, with a stop token of its own. @returns {Reads} */
export function newReads() {
  return /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, raw: construct(SavedWeakMap, []),
    active: construct(SavedWeakSet, []), steps: 0, stop: null, token: { __proto__: null }, at: 'section' }));
}

/** Own-data copies of the section and the metrics, read through one fresh memo; a stopped read becomes a
 * WebSnapshotReadError naming the argument it was reading. Only this call's own token stops it: any other value a
 * trap throws, another call's token included, reads as no object. @param {unknown} section
 * @param {unknown} metrics @param {Reads} [reads]
 * @returns {{ __proto__?: null, section: unknown, metrics: unknown }} */
export function readArguments(section, metrics, reads = newReads()) {
  try {
    step(reads);
    const ownSection = copyOf(reads, section, 0);
    reads.at = 'metrics';
    step(reads);
    return { __proto__: null, section: ownSection, metrics: copyOf(reads, metrics, 0) };
  } catch (error) {
    if (error !== reads.token || reads.stop === null) throw error;
    const code = reads.stop, path = reads.at, message = code === 'read-depth'
      ? `${path} nests deeper than ${MAX_DEPTH} levels` : `${path} takes more than ${MAX_STEPS} reads`;
    throw new WebSnapshotReadError({ code, path, message });
  }
}
