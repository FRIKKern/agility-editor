// What slot-map.js reads from its caller: the block, the doc and the options, each object read once per call
// through one WeakMap memo shared by all three. An object's prototype and whether it is a list are asked once, its
// own keys listed once and counted before any is described, and every key described once, Symbol and hidden keys
// and a list's `length` included; a callable is refused before any of its traps can fire. A failure, a revoked or
// throwing proxy included, is kept in the memo too, and the memo is asked before any live check, so an object met
// twice reads the same both times. The block and the doc are copied under the JSON data contract the earlier
// copyData kept, with the same refusals: plain records and lists only, string keys, a dense list, enumerable data,
// no cycle, and record keys in code-unit order. Every listed key and every copied value count against MAX_STEPS, a
// shared object once per path to it, and a copy past MAX_DEPTH stops. Every built-in is taken at load.
import { OpRefused } from './place.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedOpRefused = OpRefused;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, ownKeys = SavedReflect.ownKeys, protoOf = SavedReflect.getPrototypeOf;
const describe = SavedReflect.getOwnPropertyDescriptor, define = SavedReflect.defineProperty;
export const hasOwn = SavedObject.hasOwn, isArray = SavedArray.isArray, keysOf = SavedObject.keys;
const isSafeInteger = SavedNumber.isSafeInteger, isFinite = SavedNumber.isFinite;
const OBJECT = SavedObject.prototype, ARRAY = SavedArray.prototype;
const mapGet = SavedWeakMap.prototype.get, mapSet = SavedWeakMap.prototype.set, mapHas = SavedWeakMap.prototype.has;
const mapDelete = SavedWeakMap.prototype.delete;
/** How many keys, values and comparisons one call may spend on its caller's data. */
export const MAX_STEPS = 200000;
/** How deep a copy may go below an argument. */
export const MAX_DEPTH = 64;
const NOT_JSON = 'expected acyclic JSON data', NOT_STRING = 'expected string keys';
const NOT_DENSE = 'expected a dense list', NOT_DATA = 'expected enumerable data properties';
const UNREADABLE = 'cannot be read as JSON data';

/** @typedef {{ __proto__?: null, fail: string, list: boolean, plain: boolean, keys: PropertyKey[],
 *   entries: (PropertyDescriptor | undefined)[], at: Record<string, number>, json: string | null,
 *   names: string[] }} Own */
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

/** Throws the refusal slot-map has always thrown. @param {string} code @param {string} path @param {string} message
 * @returns {never} */
export function refuse(code, path, message) {
  throw construct(SavedOpRefused, [code, message, [{ code, path, message }]]);
}

/** A fresh reader with a stop of its own for one public call. @returns {Reads} */
export function reader() {
  return /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, memo: construct(SavedWeakMap, []),
    active: construct(SavedWeakMap, []), steps: 0, stop: '', token: { __proto__: null } }));
}

/** Runs `body`; this call's own stop becomes one refusal, and anything else passes through untouched.
 * @template T @param {Reads} reads @param {() => T} body @returns {T} */
export function within(reads, body) {
  try {
    return body();
  } catch (error) {
    if (error !== reads.token) throw error;
    return refuse(reads.stop, 'input', reads.stop === 'read-depth' ? `The input nests deeper than ${MAX_DEPTH} levels`
      : `The input takes more than ${MAX_STEPS} reads`);
  }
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

/** Strings in code-unit order, stable, each comparison counted. @param {Reads} reads @param {string[]} items */
export function sortText(reads, items) {
  /** @type {string[]} */ let from = [];
  for (let i = 0; i < items.length; i += 1) push(from, items[i]);
  for (let w = 1; w < from.length; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < from.length; s += 2 * w) {
      const mid = s + w < from.length ? s + w : from.length, end = s + 2 * w < from.length ? s + 2 * w : from.length;
      for (let i = s, j = mid; i < mid || j < end;) {
        if (i < mid && j < end) charge(reads);
        push(to, i < mid && (j >= end || from[i] <= from[j]) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** One read of an object: list or not, prototype, own keys (all counted first) and each key's descriptor.
 * @param {Reads} reads @param {object} value @param {number} depth @returns {Own} */
function readOwn(reads, value, depth) {
  /** @type {Own} */ const own = { __proto__: null, fail: '', list: false, plain: false, keys: [], entries: [],
    at: { __proto__: null }, json: null, names: [] };
  try {
    own.list = apply(isArray, undefined, [value]);
    const proto = apply(protoOf, undefined, [value]);
    own.plain = own.list ? proto === ARRAY : proto === OBJECT || proto === null;
    const keys = apply(ownKeys, undefined, [value]);
    charge(reads, keys.length + 1, depth);
    for (let i = 0; i < keys.length; i += 1) {
      put(own.keys, i, keys[i]);
      put(own.entries, i, apply(describe, undefined, [value, keys[i]]));
      if (typeof keys[i] === 'string') put(own.at, keys[i], i);
    }
  } catch (error) {
    // This call's own stop passes through; anything a caller's trap throws is an unreadable object.
    if (error === reads.token) throw error;
    own.fail = UNREADABLE;
  }
  return own;
}

/** The object's one read this call: the memo is asked before anything else. @param {Reads} reads
 * @param {object} value @param {number} depth */
function ownOf(reads, value, depth) {
  if (apply(mapHas, reads.memo, [value])) return /** @type {Own} */ (apply(mapGet, reads.memo, [value]));
  const own = readOwn(reads, value, depth);
  apply(mapSet, reads.memo, [value, own]);
  return own;
}

/** @param {Own} own @param {string} key @returns {PropertyDescriptor | undefined} */
const entryOf = (own, key) => apply(hasOwn, undefined, [own.at, key]) ? own.entries[own.at[key]] : undefined;
/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** Why the read object is no JSON record or list, or '' when it may be one; its key order is kept on it.
 * @param {Reads} reads
 * @param {Own} own */
function jsonOf(reads, own) {
  if (own.json !== null) return own.json;
  own.json = own.fail || (own.plain ? '' : NOT_JSON);
  for (let i = 0; i < own.keys.length && !own.json; i += 1) if (typeof own.keys[i] !== 'string') own.json = NOT_STRING;
  if (own.json) return own.json;
  if (own.list) {
    const entry = entryOf(own, 'length');
    const length = isData(entry) ? /** @type {PropertyDescriptor} */ (entry).value : null;
    if (!apply(isSafeInteger, undefined, [length]) || own.keys.length !== length + 1) return (own.json = NOT_DENSE);
    for (let i = 0; i < length; i += 1) push(own.names, `${i}`);
  } else own.names = sortText(reads, /** @type {string[]} */ (own.keys));
  return own.json;
}

/** A copy of `value` under the JSON data contract, or the refusal copyData made at `path`. Lists and records are
 * ordinary, written by definition, keys in the order copyData wrote them. @param {Reads} reads @param {unknown} value
 * @param {string} path @param {number} [depth] @returns {unknown} */
export function copy(reads, value, path, depth = 0) {
  charge(reads, 1, depth);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (typeof value !== 'object') refuse('slot-data', path, NOT_JSON);
  const own = ownOf(reads, value, depth);
  // A list's `length` is one more read, one level down as its items are, on every path to it: the memo saves the
  // live read, never the charge, so a shared list costs what a fresh one would.
  if (own.list) charge(reads, 1, depth + 1);
  const why = jsonOf(reads, own);
  if (why === UNREADABLE) refuse('slot-data', path, why);
  if (why === NOT_JSON || apply(mapHas, reads.active, [value])) refuse('slot-data', path, NOT_JSON);
  if (why) refuse('slot-data', path, why);
  apply(mapSet, reads.active, [value, true]);
  /** @type {Record<string, unknown>} */ const out = own.list ? /** @type {never} */ ([]) : {};
  for (let i = 0; i < own.names.length; i += 1) {
    // As copyData did: each key is checked, then copied, in order, so the first refusal is the one it made.
    const key = own.names[i], entry = entryOf(own, key);
    if (!isData(entry) || /** @type {PropertyDescriptor} */ (entry).enumerable !== true) {
      apply(mapDelete, reads.active, [value]);
      refuse('slot-data', path, NOT_DATA);
    }
    put(out, key, copy(reads, /** @type {PropertyDescriptor} */ (entry).value, `${path}.${key}`, depth + 1));
  }
  apply(mapDelete, reads.active, [value]);
  return out;
}

/** The options' own data value at `key`, hidden keys included as destructuring read them; an accessor, a callable or
 * an unreadable proxy is refused, and no options, a list or a primitive has none. @param {Reads} reads
 * @param {unknown} options @param {string} key */
export function option(reads, options, key) {
  charge(reads);
  if (typeof options === 'function') refuse('slot-data', 'options', NOT_JSON);
  if (options === null || typeof options !== 'object') return undefined;
  const own = ownOf(reads, options, 0);
  if (own.fail) refuse('slot-data', 'options', own.fail);
  // A list as options means the defaults, whatever keys it holds.
  if (own.list) return undefined;
  for (let i = 0; i < own.entries.length; i += 1) {
    if (own.entries[i] !== undefined && !isData(own.entries[i])) refuse('slot-data', 'options', NOT_DATA);
  }
  const entry = entryOf(own, key);
  return entry === undefined ? undefined : entry.value;
}

/** A copied record's own value at `key`; anything else has none, and no prototype is asked.
 * @param {unknown} value @param {string} key @returns {unknown} */
export function own(value, key) {
  if (value === null || typeof value !== 'object' || !apply(hasOwn, undefined, [value, key])) return undefined;
  return /** @type {Record<string, unknown>} */ (value)[key];
}
