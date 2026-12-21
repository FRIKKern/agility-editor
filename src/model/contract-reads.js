// The reads a turn-into plan (contracts.js) makes of a block, its binding and its map: own enumerable data, each
// (object, key) and each prototype asked for once per call, so no getter runs, no prototype answers and a proxy's trap
// that throws refuses the plan as data. Copies are written with prototype-free descriptors. Every built-in, the error
// class's parent included, is taken at load.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn;
const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, protoOf = Object.getPrototypeOf;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, OBJECT = Object.prototype;
const SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set, SavedError = Error;
// Deepest value or path a plan follows, longest list it copies, and the reads and characters one call may spend.
export const DEPTH = 512, MAX_LENGTH = 65535, BUDGET = 1_000_000;

export class TurnIntoPlanError extends SavedError {
  /** @type {'type' | 'map'} */ code;
  constructor(/** @type {'type' | 'map'} */ code, /** @type {string} */ message) {
    super(message);
    define(this, 'name', field('TurnIntoPlanError'));
    define(this, 'code', field(code));
  }
}

/** @param {unknown} value @returns {PropertyDescriptor} */
export function field(value) {
  return /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true,
    configurable: true });
}

/** @param {object} target @param {string | number} key @param {unknown} value */
export const put = (target, key, value) => define(target, key, field(value));

const MISSING = 'each mapped source path must name an existing field';
export const unreadable = () => new TurnIntoPlanError('map', 'the block and its mapped values must be readable data');

/** @param {unknown} value @returns {value is object} */
export const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');

/**
 * One call's reads: each (object, key) and each object's prototype is asked for at most once. An entry is `data`
 * when the key is an own enumerable data property; an accessor is never run. A trap's throw refuses the call.
 */
export function reader() {
  const seen = new SavedMap();
  let left = BUDGET;
  /** @param {number} [cost] */
  const spend = (cost = 1) => {
    left -= cost;
    if (left < 0) throw unreadable();
  };
  /** @param {object} object @param {string | symbol} key @param {() => any} ask */
  const remember = (object, key, ask) => {
    let fields = apply(mapGet, seen, [object]);
    if (fields === undefined) apply(mapSet, seen, [object, fields = new SavedMap()]);
    let entry = apply(mapGet, fields, [key]);
    if (entry === undefined) {
      spend();
      let ok = true, found;
      try {
        found = ask();
      } catch {
        ok = false;
      }
      entry = { __proto__: null, ok, found };
      apply(mapSet, fields, [key, entry]);
    }
    if (!entry.ok) throw unreadable();
    return entry.found;
  };
  /** `data` is an own enumerable data property, whose `value` is given; `raw` is any own data property's value.
   * @param {unknown} object @param {string | number} key
   * @returns {{ data: boolean, enumerable: boolean, value: unknown, raw: unknown }} */
  const own = (object, key) => {
    if (!isObject(object)) return { data: false, enumerable: false, value: undefined, raw: undefined };
    const k = typeof key === 'number' ? '' + key : key;
    const slot = remember(object, k, () => describe(object, k));
    const raw = slot !== undefined && hasOwn(slot, 'value') ? slot.value : undefined;
    const enumerable = slot !== undefined && slot.enumerable === true, data = enumerable && hasOwn(slot, 'value');
    return { data, enumerable, value: data ? raw : undefined, raw };
  };
  /** A plain record: an object whose prototype is Object.prototype or null. @param {unknown} value */
  const isRecord = (value) => {
    if (value === null || typeof value !== 'object') return false;
    const proto = remember(value, PROTO, () => protoOf(value));
    return proto === OBJECT || proto === null;
  };
  /** The own string keys, in order. @param {object} object @returns {string[]} */
  const keysOf = (object) => {
    const all = remember(object, KEYS, () => ownKeys(object)), keys = [];
    spend(all.length);
    for (let at = 0; at < all.length; at += 1) if (typeof all[at] === 'string') put(keys, keys.length, all[at]);
    return keys;
  };
  return { own, isRecord, keysOf, spend };
}

const PROTO = Symbol('prototype'), KEYS = Symbol('keys');

/** @typedef {ReturnType<typeof reader>} Reader */

/** A name a path may use: a letter or `_`, then letters, digits, `_` and `-`. @param {string} part */
function isSegment(part) {
  if (!part.length || part === '__proto__' || part === 'constructor' || part === 'prototype') return false;
  for (let at = 0; at < part.length; at += 1) {
    const c = part[at], letter = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_';
    if (!letter && (at === 0 || !((c >= '0' && c <= '9') || c === '-'))) return false;
  }
  return true;
}

/** The parts of a dotted path of safe names, or undefined. @param {unknown} path @param {Reader} reads */
export function pathParts(path, reads) {
  if (typeof path !== 'string') return;
  reads.spend(path.length);
  /** @type {string[]} */ const parts = [];
  let from = 0;
  for (let at = 0; at <= path.length; at += 1) {
    if (at < path.length && path[at] !== '.') continue;
    let part = '';
    for (let i = from; i < at; i += 1) part += path[i];
    if (!isSegment(part)) return;
    put(parts, parts.length, part);
    from = at + 1;
  }
  return parts;
}

/** @param {unknown} block @param {string[]} parts @param {Reader} reads */
export function read(block, parts, reads) {
  /** @type {unknown} */ let value = block;
  for (let at = 0; at < parts.length; at += 1) {
    const slot = reads.isRecord(value) ? reads.own(value, parts[at]) : undefined;
    if (!slot?.data) throw new TurnIntoPlanError('map', MISSING);
    value = slot.value;
  }
  return value;
}

/**
 * A copy of `value` as data: records and lists by their own enumerable data, a hole kept a hole, a shared or cyclic
 * object copied once (as structuredClone does). A getter, a function, a symbol, any other object, a list longer than
 * MAX_LENGTH or a value deeper than DEPTH is refused.
 * @param {unknown} value @param {Reader} reads @param {Map<object, unknown>} copies @param {number} depth
 * @returns {unknown}
 */
export function copy(value, reads, copies, depth) {
  if (typeof value === 'symbol' || typeof value === 'function') throw unreadable();
  if (value === null || typeof value !== 'object') return value;
  const done = apply(mapGet, copies, [value]);
  if (done !== undefined) return done;
  if (depth > DEPTH) throw unreadable();
  let list;
  try {
    list = isArray(value);
  } catch {
    throw unreadable();
  }
  /** @type {any} */ const out = list ? [] : {};
  apply(mapSet, copies, [value, out]);
  if (list) {
    const size = /** @type {number} */ (reads.own(value, 'length').raw);
    if (!isSafeInteger(size) || size < 0 || size > MAX_LENGTH) throw unreadable();
    define(out, 'length', /** @type {PropertyDescriptor} */ ({ __proto__: null, value: size }));
    for (let at = 0; at < size; at += 1) {
      const slot = reads.own(value, at);
      if (slot.data) put(out, at, copy(slot.value, reads, copies, depth + 1));
      else if (slot.enumerable) throw unreadable();
    }
    return out;
  }
  if (!reads.isRecord(value)) throw unreadable();
  const keys = reads.keysOf(value);
  for (let at = 0; at < keys.length; at += 1) {
    const slot = reads.own(value, keys[at]);
    if (slot.data) put(out, keys[at], copy(slot.value, reads, copies, depth + 1));
    else if (slot.enumerable) throw unreadable();
  }
  return out;
}

