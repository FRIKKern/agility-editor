// What field-graph.js reads from its caller: the schema, the surfaces, the change and the doc, each object read once
// per call through one WeakMap memo that every argument shares. A failed read is cached in the same memo and checked
// before any live check, so a trap fires at most once. A callable is refused by `typeof` before any key or trap is
// read. Every own key (string and symbol, enumerable or not) is described once and charged one step; every value a
// copy visits is charged again on each path to it, so a shared object costs what it expands to. A list costs one more
// step and one more level for its `length` on every traversal, memo hits included. A read past MAX_STEPS, a copy past
// MAX_DEPTH, an accessor, a cycle, a non-plain object or a lying list stops the call with OpRefused('graph-data').
// The stop token is made per call and never leaves it. Every built-in is taken at load.
import { OpRefused } from './place.js';

const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys, protoOf = Reflect.getPrototypeOf;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isInteger = Number.isInteger, SavedWeakMap = WeakMap, SavedString = String;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const mapDelete = WeakMap.prototype.delete;
const OBJECT = Object.prototype, ARRAY = Array.prototype;
export const MAX_STEPS = 1048576;
export const MAX_DEPTH = 256;
const MAX_LENGTH = 0xffffffff;
const FAILED = { __proto__: null };

/** @typedef {{ __proto__?: null, list: boolean, keys: (string | symbol)[], enums: boolean[], data: boolean[],
 *   values: unknown[] }} Own */
/** @typedef {{ __proto__?: null, memo: WeakMap<object, Own | typeof FAILED>, active: WeakMap<object, true>,
 *   steps: number, stop: object, why: string }} Reads */

/** Defines `value` at `key` as plain enumerable data; no setter runs. @param {object} target
 * @param {string | number | symbol} key @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable, configurable: true })]);
}

/** @param {string} message @returns {never} */
function refuse(message) {
  throw new OpRefused('graph-data', message);
}

/** Runs `body` with a fresh memo and a stop token of its own; that token alone becomes a 'graph-data' refusal.
 * @template T @param {(reads: Reads) => T} body @returns {T} */
export function readCall(body) {
  const reads = /** @type {Reads} */ (/** @type {unknown} */ ({ __proto__: null, memo: construct(SavedWeakMap, []),
    active: construct(SavedWeakMap, []), steps: 0, stop: { __proto__: null }, why: '' }));
  try {
    return body(reads);
  } catch (error) {
    if (error === reads.stop) refuse(reads.why);
    throw error;
  }
}

/** @param {Reads} reads @param {string} why @returns {never} */
function halt(reads, why) {
  reads.why = why;
  throw reads.stop;
}

/** Charges one step. @param {Reads} reads @param {string} path */
function step(reads, path) {
  reads.steps += 1;
  if (reads.steps > MAX_STEPS) halt(reads, `${path}: takes more than ${MAX_STEPS} reads`);
}

/** Charges one step. @param {Reads} reads @param {string} path */
export const charge = (reads, path) => step(reads, path);

/** @param {Reads} reads @param {number} depth @param {string} path */
function deep(reads, depth, path) {
  if (depth > MAX_DEPTH) halt(reads, `${path}: nests deeper than ${MAX_DEPTH} levels`);
}

/** @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** One pass over the object's own keys, each described once and charged; null when unreadable or not plain data.
 * @param {Reads} reads @param {object} value @param {string} path @returns {Own | null} */
function ownOf(reads, value, path) {
  try {
    const list = apply(isArray, undefined, [value]), proto = apply(protoOf, undefined, [value]);
    if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) return null;
    const keys = apply(ownKeys, undefined, [value]);
    /** @type {Own} */ const own = { __proto__: null, list, keys: [], enums: [], data: [], values: [] };
    let length = -1, indexes = 0;
    for (let i = 0; i < keys.length; i += 1) {
      step(reads, path);
      const key = keys[i], entry = apply(describe, undefined, [value, key]);
      if (entry === undefined) return null;
      const data = apply(hasOwn, undefined, [entry, 'value']);
      const enumerable = apply(hasOwn, undefined, [entry, 'enumerable']) && entry.enumerable === true;
      if (list) {
        if (typeof key !== 'string' || !data) return null;
        if (key === 'length') {
          const n = entry.value;
          if (typeof n !== 'number' || !apply(isInteger, undefined, [n]) || n < 0 || n > MAX_LENGTH) return null;
          length = n;
          continue;
        }
        const index = indexOf(key);
        if (index < 0) return null;
        put(own.values, index, entry.value);
        put(own.enums, index, enumerable);
        indexes += 1;
        continue;
      }
      put(own.keys, own.keys.length, key);
      put(own.enums, own.enums.length, enumerable);
      put(own.data, own.data.length, data);
      put(own.values, own.values.length, data ? entry.value : undefined);
    }
    if (list && (length < 0 || indexes !== length || keys.length !== length + 1)) return null;
    for (let i = 0; list && i < length; i += 1) if (!apply(hasOwn, undefined, [own.values, i])) return null;
    return own;
  } catch (error) {
    if (error === reads.stop) throw error;
    return null;
  }
}

/** The object's own data, read at most once per call; the memo, failures included, is checked first.
 * @param {Reads} reads @param {object} value @param {string} path @returns {Own} */
function rawOf(reads, value, path) {
  if (apply(mapHas, reads.memo, [value])) {
    const own = apply(mapGet, reads.memo, [value]);
    if (own === FAILED) refuse(`${path}: expected acyclic JSON data`);
    return /** @type {Own} */ (own);
  }
  if (typeof value === 'function') {
    apply(mapSet, reads.memo, [value, FAILED]);
    refuse(`${path}: expected acyclic JSON data`);
  }
  const own = ownOf(reads, value, path);
  apply(mapSet, reads.memo, [value, own ?? FAILED]);
  if (own === null) refuse(`${path}: expected acyclic JSON data`);
  return own;
}

/** A deep copy of the caller's data: records with no prototype that keep each own key's enumerability (so a
 * downstream check still sees a symbol or hidden key), exact lists, primitives as they are. An accessor, a cycle,
 * a callable or anything unreadable is refused. @param {Reads} reads @param {unknown} value @param {string} path
 * @param {number} [depth] @returns {unknown} */
export function copyIn(reads, value, path, depth = 0) {
  step(reads, path);
  deep(reads, depth, path);
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
  if (apply(mapHas, reads.active, [value])) refuse(`${path}: expected acyclic JSON data`);
  const own = rawOf(reads, value, path);
  if (own.list) {
    step(reads, path);
    deep(reads, depth + 1, path);
  }
  apply(mapSet, reads.active, [value, true]);
  /** @type {object} */ const copy = own.list ? [] : { __proto__: null };
  for (let i = 0; i < (own.list ? own.values.length : own.keys.length); i += 1) {
    if (own.list) {
      put(copy, i, copyIn(reads, own.values[i], `${path}[${i}]`, depth + 1), own.enums[i]);
      continue;
    }
    const key = own.keys[i];
    if (!own.data[i]) refuse(`${path}: expected data properties`);
    const at = typeof key === 'string' ? `${path}.${key}` : `${path}[${apply(SavedString, undefined, [key])}]`;
    put(copy, key, copyIn(reads, own.values[i], at, depth + 1), own.enums[i]);
  }
  apply(mapDelete, reads.active, [value]);
  return copy;
}

/** The own slot `key` of `value` as main's descriptor read saw it: absent, data (with its value) or an accessor
 * (never run). A primitive is read through the saved descriptor reader, which has no traps; null throws as before.
 * @param {Reads} reads @param {unknown} value @param {string} key @param {string} path @param {number} [depth]
 * @returns {{ __proto__?: null, found: boolean, data: boolean, value: unknown }} */
export function slotOf(reads, value, key, path, depth = 0) {
  step(reads, path);
  deep(reads, depth, path);
  if (value === null || value === undefined || (typeof value !== 'object' && typeof value !== 'function')) {
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined) return { __proto__: null, found: false, data: false, value: undefined };
    const data = apply(hasOwn, undefined, [entry, 'value']);
    return { __proto__: null, found: true, data, value: data ? entry.value : undefined };
  }
  const own = rawOf(reads, value, path);
  if (own.list) {
    const length = own.values.length, index = indexOf(key);
    if (key === 'length') return { __proto__: null, found: true, data: true, value: length };
    const found = index >= 0 && index < length;
    return { __proto__: null, found, data: true, value: found ? own.values[index] : undefined };
  }
  for (let i = 0; i < own.keys.length; i += 1)
    if (own.keys[i] === key) return { __proto__: null, found: true, data: own.data[i], value: own.values[i] };
  return { __proto__: null, found: false, data: false, value: undefined };
}

/** Whether `value` is a list (or unreadable, so no record), asking the memo first: an object this call already read
 * answers from its snapshot, one that failed is refused, and only an unread object is asked live.
 * @param {Reads} reads @param {unknown} value @param {string} path */
export function listed(reads, value, path) {
  if (value === null || typeof value !== 'object') return false;
  if (apply(mapHas, reads.memo, [value])) return rawOf(reads, value, path).list;
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return true;
  }
}
