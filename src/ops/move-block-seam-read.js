// What seam 1 reads from its caller in move-block-seam.js: the section, the block ids and the layout under it. Each
// object is described once per call, through one memo shared by every argument: one key list and one descriptor per
// key, `length` on a list included, so no getter, setter or prototype member runs or supplies a value. The layout is
// copied as validateSection reads it: a cycle back to an active ancestor is left out, and a shared object is read
// once however many paths reach it. A copy is reused only when no cycle was cut inside it, so a copy made on one
// path never stands in on another; a copy past MAX_DEPTH levels or MAX_VISITS steps is unreadable, never a stack
// overflow or a hang. Every built-in is taken at load, so a page that later replaces one changes nothing here.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect;
const apply = REFLECT.apply, construct = REFLECT.construct, ownKeys = REFLECT.ownKeys;
const describe = REFLECT.getOwnPropertyDescriptor, define = REFLECT.defineProperty;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray, isSafe = GLOBAL.Number.isSafeInteger;
const charCodeAt = GLOBAL.String.prototype.charCodeAt, SavedWeakMap = GLOBAL.WeakMap;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const weakHas = SavedWeakMap.prototype.has, weakDelete = SavedWeakMap.prototype.delete;

/** Thrown, by identity, for whatever cannot be read: seamFindings names it as validateSection's one finding. */
export const UNREADABLE = Object.freeze({ __proto__: null });
export const MAX_DEPTH = 1024;
export const MAX_VISITS = 1 << 16;

/** Defines `value` at `key` as plain data, through a descriptor with no prototype.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true });
  apply(define, undefined, [target, key, entry]);
}

/** The array index `key` writes, as String writes one (0 to 2^32 - 2), else -1. @param {string} key */
function indexOf(key) {
  if (key.length === 0 || key.length > 10 || (key.length > 1 && apply(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < 0xffffffff ? index : -1;
}

/** @typedef {{ data: Record<string, unknown>, names: string[], list: boolean, whole: boolean, length: number }} Raw */

/** One pass over an object's own keys, each described once, into a record with no prototype. On a list every listed
 * key counts, a symbol or a key with no descriptor too, and its own data `length` is read in the same pass: it is
 * whole when that length is a safe integer to 2^32 - 1, its keys are exactly the length and `length`, and each index
 * below the length is own enumerable data. On a record `length` is a key like any other. @param {object} value */
function readOnce(value) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  /** @type {string[]} */ const names = [];
  const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
  let length = -1, indexes = 0, top = -1;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') continue;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined) continue;
    const plain = apply(hasOwn, undefined, [entry, 'value']);
    if (list && key === 'length') {
      if (plain && typeof entry.value === 'number') length = entry.value;
      continue;
    }
    if (!plain || entry.enumerable !== true) continue;
    put(data, key, entry.value);
    put(names, names.length, key);
    const index = list ? indexOf(key) : -1;
    if (index >= 0) indexes++;
    if (index > top) top = index;
  }
  const whole = list && apply(isSafe, undefined, [length]) && length >= 0 && length <= 0xffffffff &&
    keys.length === length + 1 && indexes === length && top < length;
  return /** @type {Raw} */ ({ __proto__: null, data, names, list, whole, length });
}

/** A reader for one call. `record` gives an object's own data and `copy` the layout as validateSection reads it;
 * both throw UNREADABLE for what a trap, a revoked proxy or a non-object makes unreadable. */
export function seamReader() {
  const raws = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []);
  const active = construct(SavedWeakMap, []);
  let depth = 0, low = MAX_DEPTH, visits = 0;

  /** @param {unknown} value @returns {Raw} */
  const raw = (value) => {
    if (value === null || typeof value !== 'object') throw UNREADABLE;
    if (!apply(weakHas, raws, [value])) {
      /** @type {Raw | null} */ let read = null;
      try { read = readOnce(value); } catch { read = null; }
      apply(weakSet, raws, [value, read]);
    }
    const read = apply(weakGet, raws, [value]);
    if (read === null) throw UNREADABLE;
    return read;
  };

  /** @param {unknown} value @returns {unknown} */
  const copy = (value) => {
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakHas, active, [value])) {
      const at = apply(weakGet, active, [value]);
      if (at < low) low = at;
      return undefined;
    }
    if (apply(weakHas, copies, [value])) return apply(weakGet, copies, [value]);
    visits++;
    if (visits > MAX_VISITS || depth >= MAX_DEPTH) throw UNREADABLE;
    const own = raw(value), at = depth, outer = low;
    apply(weakSet, active, [value, at]);
    depth++;
    low = MAX_DEPTH;
    /** @type {Record<string, unknown>} */ const kids = { __proto__: null };
    for (let i = 0; i < own.names.length; i++) put(kids, own.names[i], copy(own.data[own.names[i]]));
    depth--;
    apply(weakDelete, active, [value]);
    /** @type {unknown} */ let out = kids;
    if (own.list) {
      /** @type {unknown[]} */ const items = [];
      for (let i = 0; own.whole && i < own.length; i++) put(items, i, kids[`${i}`]);
      out = own.whole ? items : undefined;
    }
    // With no cut inside, nothing below can be an ancestor on another path either: the copy is the same everywhere.
    if (low === MAX_DEPTH) apply(weakSet, copies, [value, out]);
    if (outer < low) low = outer;
    return out;
  };

  /** @param {unknown} value */
  const record = (value) => raw(value).data;
  return { record, copy: (/** @type {unknown} */ value) => { depth = 0; low = MAX_DEPTH; return copy(value); } };
}
