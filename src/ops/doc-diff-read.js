// What doc-diff.js reads from its caller: every snapshot of one call, read through one memo shared by all of them.
// A read lists an object's list-ness and own keys once, then describes each key once; the diff reads only the copy,
// so a getter never runs, a planted Object.prototype key supplies nothing, and a proxy's traps fire once per object.
// Records copy onto a null prototype with each own data key kept as it was (enumerable or not), so a named read and
// a spread see what they saw on `main`; an accessor, a key listed with no descriptor and a Symbol key are left out.
// A list keeps its items by index once every key and its own `length` (0 to 2^32 - 1) are checked. A hole is copied
// as an own undefined, so no read of the copy reaches Array.prototype or Object.prototype, and the ledger gives it
// back as a hole, as `main` and the diff panel's sparse snapshots expect. An accessor item, a listed index with no
// descriptor or a key that is no index is a TypeError, as is a function (a callable proxy included) and an object a
// trap makes unreadable.
// Every visit (a primitive, an undefined, a shared object once per path), every own key and every hole count against
// MAX_STEPS, and nesting past MAX_DEPTH or into itself stops: each a RangeError that names the snapshot.
// Every built-in is taken at load.
const apply = Reflect.apply, construct = Reflect.construct, ownKeys = Reflect.ownKeys;
const describe = Reflect.getOwnPropertyDescriptor, define = Reflect.defineProperty, create = Object.create;
const hasOwn = Object.hasOwn, objectKeys = Object.keys, isArray = Array.isArray, isInteger = Number.isInteger;
const SavedWeakMap = WeakMap, SavedWeakSet = WeakSet, SavedTypeError = TypeError, SavedRangeError = RangeError;
const mapGet = WeakMap.prototype.get, mapSet = WeakMap.prototype.set, mapHas = WeakMap.prototype.has;
const setHas = WeakSet.prototype.has, setAdd = WeakSet.prototype.add, setDelete = WeakSet.prototype.delete;
export const MAX_STEPS = 1000000;
export const MAX_DEPTH = 128;
const MAX_LENGTH = 0xffffffff;
/** Each list copy's raw items, so detach gives a hole copied as undefined back as a hole. */
const holes = construct(SavedWeakMap, []);

/** One object as read once: a list's items, or a record's data keys, values and enumerability; `bad` refuses it.
 * @typedef {{ __proto__?: null, bad: string | null, list: boolean, names: string[], values: unknown[],
 *   shown: boolean[] }} Own */
/** @typedef {{ __proto__?: null, raw: WeakMap<object, Own>, active: WeakSet<object>, steps: number,
 *   stop: string | null, token: object }} Reads */

/** Defines `value` at `key` as plain data; no setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value @param {boolean} [shown] whether the key is enumerable */
export function put(target, key, value, shown = true) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: shown, configurable: true })]);
}

/** Array.isArray, saved; for the copies only. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** An object that is no list; for the copies only.
 * @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);
/** A record's own data value at `key`, else undefined. @param {unknown} value @param {string} key */
export function own(value, key) {
  const entry = isRecord(value) ? apply(describe, undefined, [value, key]) : undefined;
  return entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
}
/** @param {object} value @returns {string[]} */
const keysOf = (value) => apply(objectKeys, undefined, [value]);

/** Stops the call with its own token. @param {Reads} reads @param {string} why @returns {never} */
function stop(reads, why) {
  reads.stop = why;
  throw reads.token;
}

/** Counts `count` visits or keys. @param {Reads} reads @param {number} [count] */
function step(reads, count = 1) {
  reads.steps += count;
  if (reads.steps > MAX_STEPS) stop(reads, `takes more than ${MAX_STEPS} reads`);
}

/** A key's index when String writes it that way, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && '' + index === key ? index : -1;
}

/** @param {string} bad @returns {Own} */
const refused = (bad) => ({ __proto__: null, bad, list: false, names: [], values: [], shown: [] });

/** A list's items by index, holes kept. Every key must be `length` or an index below the own `length`, and each
 * hole is counted, before an item is described. @param {Reads} reads @param {object} value
 * @param {PropertyKey[]} keys @returns {Own} */
function listOf(reads, value, keys) {
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i] !== 'length' && indexOf(keys[i]) < 0) return refused('expected a list with only index keys');
  }
  const entry = apply(describe, undefined, [value, 'length']);
  const length = entry !== undefined && apply(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
    return refused('expected a list with a whole length');
  for (let i = 0; i < keys.length; i += 1) {
    if (indexOf(keys[i]) >= length) return refused('expected a list with no item past its length');
  }
  // Keys are unique and all below `length`, so `length + 1 - keys.length` indexes are holes; each counts as a key.
  if (keys.length !== length + 1) step(reads, length + 1 - keys.length);
  /** @type {unknown[]} */ const values = [];
  apply(define, undefined, [values, 'length', { __proto__: null, value: length }]);
  for (let i = 0; i < keys.length; i += 1) {
    const index = indexOf(keys[i]);
    if (index < 0) continue;
    const item = apply(describe, undefined, [value, keys[i]]);
    if (item === undefined || !apply(hasOwn, undefined, [item, 'value'])) return refused('expected data items');
    put(values, index, item.value);
  }
  return { __proto__: null, bad: null, list: true, names: [], values, shown: [] };
}

/** A record's own string data keys, each described once. @param {object} value @param {PropertyKey[]} keys
 * @returns {Own} */
function recordOf(value, keys) {
  /** @type {Own} */ const read = { __proto__: null, bad: null, list: false, names: [], values: [], shown: [] };
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) continue;
    put(read.names, read.names.length, key);
    put(read.values, read.values.length, entry.value);
    put(read.shown, read.shown.length, entry.enumerable === true);
  }
  return read;
}

/** One pass over an object, its keys counted before one is described; a trap's throw makes it unreadable.
 * @param {Reads} reads @param {object} value @returns {Own} */
function ownOf(reads, value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    step(reads, keys.length);
    return list ? listOf(reads, value, keys) : recordOf(value, keys);
  } catch (error) {
    if (error === reads.token) throw error;
    return refused('could not be read');
  }
}

/** A fresh copy of `value`, its raw read memoised; depth is checked right after the visit is counted.
 * @param {Reads} reads @param {unknown} value @param {string} at @param {number} depth @returns {unknown} */
function copyOf(reads, value, at, depth) {
  step(reads);
  if (depth > MAX_DEPTH) stop(reads, `nests deeper than ${MAX_DEPTH} levels`);
  if (typeof value === 'function') throw construct(SavedTypeError, [`${at}: expected data, not a function`]);
  if (value === null || typeof value !== 'object') return value;
  if (apply(setHas, reads.active, [value])) stop(reads, 'nests inside itself');
  let read = apply(mapGet, reads.raw, [value]);
  if (!apply(mapHas, reads.raw, [value])) {
    read = ownOf(reads, value);
    apply(mapSet, reads.raw, [value, read]);
  }
  if (read.bad !== null) throw construct(SavedTypeError, [`${at}: ${read.bad}`]);
  apply(setAdd, reads.active, [value]);
  /** @type {unknown[] | Record<string, unknown>} */ const copy = read.list ? [] : apply(create, undefined, [null]);
  if (read.list) apply(define, undefined, [copy, 'length', { __proto__: null, value: read.values.length }]);
  for (let i = 0; i < read.values.length; i += 1) {
    if (read.list && !apply(hasOwn, undefined, [read.values, i])) {
      step(reads);
      put(copy, i, undefined);
      continue;
    }
    put(copy, read.list ? i : read.names[i], copyOf(reads, read.values[i], at, depth + 1), read.list || read.shown[i]);
  }
  apply(setDelete, reads.active, [value]);
  if (read.list) apply(mapSet, holes, [copy, read.values]);
  return copy;
}

/** Own-data copies of one call's snapshots, through one fresh memo and budget.
 * @param {string[]} names @param {unknown[]} values @returns {unknown[]} */
export function readSnapshots(names, values) {
  /** @type {Reads} */ const reads = { __proto__: null, raw: construct(SavedWeakMap, []),
    active: construct(SavedWeakSet, []), steps: 0, stop: null, token: { __proto__: null } };
  /** @type {unknown[]} */ const copies = [];
  let at = '';
  try {
    for (let i = 0; i < names.length; i += 1) {
      at = names[i];
      put(copies, i, copyOf(reads, i < values.length ? values[i] : undefined, at, 0));
    }
  } catch (error) {
    if (error !== reads.token || reads.stop === null) throw error;
    throw construct(SavedRangeError, [`${at} ${reads.stop}`]);
  }
  return copies;
}

/** Whether two copies hold the same JSON data. @param {unknown} a @param {unknown} b @returns {boolean} */
export function equal(a, b) {
  if (a === b) return true;
  if (isList(a) && isList(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) if (!equal(a[i], b[i])) return false;
    return true;
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = keysOf(a);
  if (keys.length !== keysOf(b).length) return false;
  for (let i = 0; i < keys.length; i += 1) {
    if (!apply(hasOwn, undefined, [b, keys[i]]) || !equal(a[keys[i]], b[keys[i]])) return false;
  }
  return true;
}

/** A detached copy with its record keys sorted, on ordinary prototypes. @template T @param {T} value @returns {T} */
export function detach(value) {
  return /** @type {T} */ (detached(value));
}

/** @param {unknown} value @returns {unknown} */
function detached(value) {
  if (isList(value)) {
    /** @type {unknown[]} */ const out = [];
    apply(define, undefined, [out, 'length', { __proto__: null, value: value.length }]);
    const items = apply(mapHas, holes, [value]) ? apply(mapGet, holes, [value]) : value;
    for (let i = 0; i < value.length; i += 1) if (apply(hasOwn, undefined, [items, i])) put(out, i, detached(value[i]));
    return out;
  }
  if (!isRecord(value)) return value;
  const keys = keysOf(value);
  for (let i = 1; i < keys.length; i += 1) {
    const key = keys[i];
    let j = i - 1;
    for (; j >= 0 && keys[j] > key; j -= 1) keys[j + 1] = keys[j];
    keys[j + 1] = key;
  }
  /** @type {Record<string, unknown>} */ const out = {};
  for (let i = 0; i < keys.length; i += 1) put(out, keys[i], detached(value[keys[i]]));
  return out;
}
