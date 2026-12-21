// What tui-transform.js reads from its caller: the section, the options, a surface or a pane list, each object read
// once per call through one WeakMap memo that keeps each read and its failure and is asked before any live check, so
// a proxy revoked after its first read reads the same again. An object's list check, own keys (all counted before
// any is described) and each key's descriptor are read once, Symbol, hidden and list `length` keys included;
// a callable is left out before any trap can fire. Copies keep what copyOwn kept: own enumerable string-keyed data,
// in key order, as ordinary records and lists; a list also keeps its own length, so trailing holes stay holes. An
// accessor, a callable, a cycle or an object a trap makes unreadable is left out. Every key, value, list length,
// comparison and output clone counts against MAX_STEPS, a shared object once per path to it, and nothing goes deeper
// than MAX_DEPTH. Every built-in is taken at load.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedMath = Math;
const SavedWeakMap = WeakMap, SavedRangeError = RangeError, SavedTypeError = TypeError;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, ownKeys = SavedReflect.ownKeys, same = SavedObject.is;
const describe = SavedReflect.getOwnPropertyDescriptor, define = SavedReflect.defineProperty;
export const remove = SavedReflect.deleteProperty;
export const hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray, keysOf = SavedObject.keys;
export const isFinite = SavedNumber.isFinite, isSafeInteger = SavedNumber.isSafeInteger;
export const isInteger = SavedNumber.isInteger;
export const max = SavedMath.max, round = SavedMath.round;
const trim = String.prototype.trim, startsWith = String.prototype.startsWith;
const mapGet = SavedWeakMap.prototype.get, mapSet = SavedWeakMap.prototype.set, mapHas = SavedWeakMap.prototype.has;
const mapDelete = SavedWeakMap.prototype.delete;
/** How many keys, values and comparisons one call may spend on its caller's data: room for the 100 000-object tree
 * the terminal key router (src/core/tui-keys-read.js) may hand on, at a few reads per object. */
export const MAX_STEPS = 1000000;
/** How deep a copy may go below an argument: as deep as that router copies. */
export const MAX_DEPTH = 512;
/** What a copy leaves out. */
export const SKIP = SavedObject.freeze({ __proto__: null });

/** @typedef {{ __proto__?: null, fail: boolean, list: boolean, keys: PropertyKey[],
 *   entries: (PropertyDescriptor | undefined)[], length: number }} Own */
/** @typedef {{ __proto__?: null, memo: WeakMap<object, Own>, active: WeakMap<object, true>, steps: number,
 *   stop: string, token: object }} Reads */

/** Defines `value` at `key` as plain data; no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}
/** @param {unknown[]} list @param {unknown} value */
export const push = (list, value) => put(list, list.length, value);
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text @param {string} start */
export const begins = (text, start) => apply(startsWith, text, [start]);

/** A fresh error from the constructor taken at load. @param {'range' | 'type'} kind @param {string} message
 * @returns {never} */
export function fail(kind, message) {
  throw construct(kind === 'range' ? SavedRangeError : SavedTypeError, [message]);
}

/** A fresh reader with a stop of its own for one public call. @returns {Reads} */
export function reader() {
  return /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, memo: construct(SavedWeakMap, []),
    active: construct(SavedWeakMap, []), steps: 0, stop: '', token: { __proto__: null } }));
}

/** The words for this call's stop. @param {Reads} reads */
export const stopWords = (reads) => reads.stop === 'read-depth'
  ? `terminal input nests deeper than ${MAX_DEPTH} levels` : `terminal input takes more than ${MAX_STEPS} reads`;

/** Runs `body`; this call's own stop goes to `stopped`, and anything else passes through untouched.
 * @template T @param {Reads} reads @param {() => T} body @param {(reads: Reads) => T} stopped @returns {T} */
export function within(reads, body, stopped) {
  try {
    return body();
  } catch (error) {
    if (error !== reads.token) throw error;
    return stopped(reads);
  }
}

/** A RangeError with the stop's code, for a call that throws. @param {Reads} reads @returns {never} */
export function stopThrown(reads) {
  const error = construct(SavedRangeError, [stopWords(reads)]);
  put(error, 'code', reads.stop);
  throw error;
}

/** Counts `n` reads at `depth`; stops the call past MAX_STEPS or MAX_DEPTH. @param {Reads} reads
 * @param {number} [n] @param {number} [depth] */
export function charge(reads, n = 1, depth = 0) {
  reads.steps += n;
  if (reads.steps > MAX_STEPS) reads.stop = 'read-steps';
  else if (depth > MAX_DEPTH) reads.stop = 'read-depth';
  else return;
  throw reads.token;
}

/** @param {PropertyDescriptor | undefined} entry @param {string} key */
const has = (entry, key) => entry !== undefined && apply(hasOwn, undefined, [entry, key]);

/** One read of an object: list or not, own keys (all counted first) and each key's descriptor once, `length` too.
 * @param {Reads} reads @param {object} value @param {number} depth @returns {Own} */
function readOwn(reads, value, depth) {
  /** @type {Own} */ const own = { __proto__: null, fail: false, list: false, keys: [], entries: [], length: -1 };
  try {
    own.list = apply(isArray, undefined, [value]);
    const keys = apply(ownKeys, undefined, [value]);
    charge(reads, keys.length + 1, depth);
    for (let i = 0; i < keys.length; i += 1) {
      const entry = apply(describe, undefined, [value, keys[i]]);
      put(own.keys, i, keys[i]);
      put(own.entries, i, entry);
      if (own.list && keys[i] === 'length' && has(entry, 'value')) {
        const length = /** @type {PropertyDescriptor} */ (entry).value;
        if (typeof length === 'number' && length >>> 0 === length) own.length = length;
      }
    }
  } catch (error) {
    // This call's own stop passes through; anything a caller's trap throws makes the object unreadable.
    if (error === reads.token) throw error;
    own.fail = true;
  }
  return own;
}

/** The object's one read this call; the memo is asked before anything else, and a memoized object's keys are
 * charged again on every path to it. @param {Reads} reads @param {object} value @param {number} depth */
function ownOf(reads, value, depth) {
  if (!apply(mapHas, reads.memo, [value])) {
    const own = readOwn(reads, value, depth);
    apply(mapSet, reads.memo, [value, own]);
    return own;
  }
  const own = /** @type {Own} */ (apply(mapGet, reads.memo, [value]));
  charge(reads, own.keys.length + 1, depth);
  return own;
}

/** A copy of `value`'s own data, or SKIP for what copyOwn left out. @param {Reads} reads @param {unknown} value
 * @param {number} [depth] @returns {unknown} */
export function copy(reads, value, depth = 0) {
  charge(reads, 1, depth);
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return SKIP;
  if (value === null || typeof value !== 'object') return value;
  const own = ownOf(reads, value, depth);
  if (own.fail || apply(mapHas, reads.active, [value])) return SKIP;
  // A list's `length` is one more read, one level down as its items are, on every path to it.
  if (own.list) charge(reads, 1, depth + 1);
  apply(mapSet, reads.active, [value, true]);
  /** @type {Record<string, unknown>} */ const out = own.list ? /** @type {never} */ ([]) : {};
  for (let i = 0; i < own.keys.length; i += 1) {
    const key = own.keys[i], entry = own.entries[i];
    if (typeof key !== 'string' || !has(entry, 'value') || !has(entry, 'enumerable')) continue;
    if (/** @type {PropertyDescriptor} */ (entry).enumerable !== true) continue;
    const kept = copy(reads, /** @type {PropertyDescriptor} */ (entry).value, depth + 1);
    if (kept !== SKIP) put(out, key, kept);
  }
  // Trailing holes stay holes: the length is the list's own, checked when it was read.
  if (own.list && own.length >= 0) apply(define, undefined, [out, 'length', { __proto__: null, value: own.length,
    writable: true }]);
  apply(mapDelete, reads.active, [value]);
  return out;
}

/** Whether a copied value is a record: an object that is no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !apply(isArray, undefined, [value]);

/** A copied record's own value at `key`; a list or any other value has none, and no prototype is asked.
 * @param {unknown} value @param {string} key @returns {unknown} */
export function field(value, key) {
  return isRecord(value) && apply(hasOwn, undefined, [value, key]) ? value[key] : undefined;
}

/** A copied list's own items below its length, each counted; holes and anything else give none.
 * @param {Reads} reads @param {unknown} list @param {number} depth @returns {unknown[]} */
export function items(reads, list, depth) {
  /** @type {unknown[]} */ const out = [];
  if (list === null || typeof list !== 'object' || !apply(isArray, undefined, [list])) return out;
  const value = /** @type {unknown[]} */ (list);
  charge(reads, value.length + 1, depth + 1);
  for (let i = 0; i < value.length; i += 1) if (apply(hasOwn, undefined, [value, i])) push(out, value[i]);
  return out;
}

/** A copied list's items when it is dense and exactly `size` long, else null. @param {Reads} reads
 * @param {unknown} list @param {number} size @returns {unknown[] | null} */
export function tuple(reads, list, size) {
  if (!apply(isArray, undefined, [list]) || /** @type {unknown[]} */ (list).length !== size) return null;
  const out = items(reads, list, 0);
  return out.length === size ? out : null;
}

/** Equality for copied data, keys in any order, each step counted. @param {Reads} reads @param {unknown} a
 * @param {unknown} b @param {number} [depth] @returns {boolean} */
export function sameData(reads, a, b, depth = 0) {
  charge(reads, 1, depth);
  if (same(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const list = apply(isArray, undefined, [a]);
  if (list !== apply(isArray, undefined, [b])) return false;
  if (list && /** @type {unknown[]} */ (a).length !== /** @type {unknown[]} */ (b).length) return false;
  const keys = apply(keysOf, undefined, [a]), others = apply(keysOf, undefined, [b]);
  charge(reads, keys.length + others.length, depth);
  if (keys.length !== others.length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (!apply(hasOwn, undefined, [b, key])) return false;
    const left = /** @type {Record<string, unknown>} */ (a), right = /** @type {Record<string, unknown>} */ (b);
    if (!sameData(reads, left[key], right[key], depth + 1)) return false;
  }
  return true;
}
