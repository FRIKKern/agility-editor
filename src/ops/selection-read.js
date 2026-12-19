// What selection-ops.js reads from its caller: sections, frames, places, ids, rectangles, deltas and options, as own
// data, once per call, with every built-in taken here at load and called through the saved Reflect.apply. One reader
// per call keeps one WeakMap: an object's list-ness and own keys are read once, each string key is described once into
// a record with no prototype, and an object whose list-ness, keys or descriptors could not be read is remembered as
// failed, so it is asked once and is no data. A function, a callable proxy included, is never read: no trap of it
// runs. Every visit and own key (string or symbol, enumerable or not), a memo hit included, is charged to the call's
// own budget; a list's length is one more step at one more level on every visit. Sorts charge each comparison and
// clones each key they write. Past MAX_VISITS steps or MAX_DEPTH levels the call's own stop is thrown, which only
// `guarded` catches: the planner then returns its empty answer, never a hang, a stack overflow or what a trap threw.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object, NUMBER = GLOBAL.Number;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn;
const isArray = GLOBAL.Array.isArray, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const SavedSet = GLOBAL.Set, setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const setDelete = SavedSet.prototype.delete;
const safe = NUMBER.isSafeInteger, finite = NUMBER.isFinite, integer = NUMBER.isInteger;
export const MAX_SAFE = NUMBER.MAX_SAFE_INTEGER, min = GLOBAL.Math.min, max = GLOBAL.Math.max;
export const round = GLOBAL.Math.round;

/** How many levels may enclose a value read. */
export const MAX_DEPTH = 256;
/** How many visits, own keys, comparisons and written keys one call may spend, memo hits included. */
export const MAX_VISITS = 1 << 20;

/** @param {unknown} v @returns {v is number} */
export const isSafe = (v) => apply(safe, undefined, [v]);
/** @param {unknown} v @returns {v is number} */
export const isFinite = (v) => apply(finite, undefined, [v]);
/** @param {unknown} v @returns {v is number} */
export const isInteger = (v) => apply(integer, undefined, [v]);
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);
/** A Set built here. @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @param {Set<unknown>} set @param {unknown} v */
export const inSet = (set, v) => apply(setHas, set, [v]);
/** @param {Set<unknown>} set @param {unknown} v */
export const addTo = (set, v) => { apply(setAdd, set, [v]); };
/** Whether `v` was in the set, which it no longer is. @param {Set<unknown>} set @param {unknown} v */
export const take = (set, v) => apply(setDelete, set, [v]);

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** Appends as plain data, so no Array.prototype setter runs. @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

/** The array index `key` names (0 to 2^32 - 2), written the one way String writes it, else -1. @param {string} key */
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

/** What a call knows of one object. `data` holds its own enumerable string-keyed data (for a list, its indexes below
 * its own data `length` only, which is -1 when that is no valid length); `items` are a list's values in key order,
 * holes left out. @typedef {{ failed: boolean, list: boolean, count: number, keys: string[],
 *   data: Record<string, unknown>, length: number, items: unknown[] }} Entry */
/** @returns {Entry} */
const blank = () => /** @type {Entry} */ ({ __proto__: null, failed: false, list: false, count: 0, keys: [],
  data: { __proto__: null }, length: -1, items: [] });
const FAILED = blank();
FAILED.failed = true;
freeze(FAILED.keys); freeze(FAILED.data); freeze(FAILED.items); freeze(FAILED);
/** No data: a primitive, a function, or what could not be read. */
export const NONE = freeze({ __proto__: null });

/** One own data value, described once; an accessor, no descriptor or (unless `hidden` is allowed, as for a list's
 * `length`) a non-enumerable key is none (`NONE`).
 * @param {object} value @param {string} key @param {boolean} [hidden] */
function described(value, key, hidden = false) {
  const field = apply(describe, undefined, [value, key]);
  if (field === undefined || !has(field, 'value')) return NONE;
  if (!hidden && (!has(field, 'enumerable') || field.enumerable !== true)) return NONE;
  return field.value;
}

/** A reader for one call: one memo, one budget and one private stop for everything it reads. */
export function selectionReader() {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, spent: 0 }, stop = freeze({ __proto__: null });
  /** @param {number} steps */
  const charge = (steps) => {
    budget.spent += steps;
    if (budget.spent > MAX_VISITS) throw stop;
  };
  /** @param {number} depth */
  const visit = (depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw stop;
  };
  /** @param {object} value @param {number} depth @returns {Entry} */
  const fresh = (value, depth) => {
    /** @type {Entry} */ let entry;
    try {
      const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
      charge(keys.length);
      entry = blank();
      entry.list = list;
      entry.count = keys.length;
      if (list) {
        visit(depth + 1);
        const size = described(value, 'length', true);
        entry.length = typeof size === 'number' && size >>> 0 === size ? size : -1;
      }
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== 'string' || (list && (key === 'length' || indexOf(key) < 0))) continue;
        if (list && indexOf(key) >= entry.length) continue;
        const held = described(value, key);
        if (held === NONE) continue;
        append(entry.keys, key);
        put(entry.data, key, held);
        if (list) append(entry.items, held);
      }
    } catch (error) {
      if (error === stop) throw stop;
      entry = FAILED;
    }
    apply(weakSet, memo, [value, entry]);
    return entry;
  };
  /** The call's entry for `value`, or FAILED for a primitive, a function or what could not be read.
   * @param {unknown} value @param {number} depth @returns {Entry} */
  const entry = (value, depth) => {
    visit(depth);
    if (value === null || typeof value !== 'object') return FAILED;
    const known = apply(weakGet, memo, [value]);
    if (known === undefined) return fresh(value, depth);
    const seen = /** @type {Entry} */ (known);
    charge(seen.count);
    if (seen.list) visit(depth + 1);
    return seen;
  };
  /** A record's own data, or an empty one for a list or no record. @param {unknown} value @param {number} depth */
  const record = (value, depth) => {
    const of = entry(value, depth);
    return of.list ? FAILED.data : of.data;
  };
  /** Whether `value` is a readable object that is no list. @param {unknown} value @param {number} depth */
  const isRecord = (value, depth) => {
    const of = entry(value, depth);
    return !of.failed && !of.list;
  };
  /** A record's own enumerable string keys, in key order. @param {unknown} value @param {number} depth */
  const keys = (value, depth) => {
    const of = entry(value, depth);
    return of.list ? FAILED.keys : of.keys;
  };
  /** A list's own `length` (-1 when none) and items below it. @param {unknown} value @param {number} depth */
  const list = (value, depth) => {
    const of = entry(value, depth);
    return of.list ? of : FAILED;
  };
  /** A sorted copy, stable, each comparison charged. @template T @param {T[]} items @param {(a: T, b: T) => number} by
   * @returns {T[]} */
  const sorted = (items, by) => {
    if (items.length < 2) { const one = []; for (let i = 0; i < items.length; i++) append(one, items[i]); return one; }
    const half = items.length >>> 1;
    /** @type {T[]} */ const low = [], high = [], out = [];
    for (let i = 0; i < items.length; i++) append(i < half ? low : high, items[i]);
    const a = sorted(low, by), b = sorted(high, by);
    let i = 0, j = 0;
    while (i < a.length || j < b.length) {
      charge(1);
      if (j >= b.length || (i < a.length && by(a[i], b[j]) <= 0)) append(out, a[i++]);
      else append(out, b[j++]);
    }
    return out;
  };
  const active = newSet();
  /** A copy of a value's own data: a function, a symbol, what cannot be read or a cycle is left out (undefined).
   * A list keeps its own length, trailing holes included.
   * @param {unknown} value @param {number} depth @returns {unknown} */
  const clone = (value, depth) => {
    if (typeof value === 'function' || typeof value === 'symbol') return;
    if (value === null || typeof value !== 'object') return value;
    const of = entry(value, depth);
    if (of.failed || inSet(active, value)) return;
    addTo(active, value);
    const copy = of.list ? [] : {};
    for (let i = 0; i < of.keys.length; i++) {
      charge(1);
      const kept = clone(of.data[of.keys[i]], depth + 1);
      if (kept !== undefined) put(copy, of.keys[i], kept);
    }
    if (of.list && of.length >= 0) {
      apply(define, undefined, [copy, 'length', { __proto__: null, value: of.length, writable: true }]);
    }
    take(active, value);
    return copy;
  };
  /** Runs `body`; the call's own stop makes it `empty`. @template T @param {() => T} body @param {T} empty */
  const guarded = (body, empty) => {
    try {
      return body();
    } catch (error) {
      if (error === stop) return empty;
      throw error;
    }
  };
  return { __proto__: null, record, isRecord, keys, list, sorted, clone, charge, guarded };
}

/** @typedef {ReturnType<typeof selectionReader>} Reader */
