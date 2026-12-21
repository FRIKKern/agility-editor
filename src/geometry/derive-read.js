// What derive.js reads from its caller: sections, frames, places, areas and focal points, as own data, once per call,
// with every built-in taken here at load and called through the saved Reflect.apply. One reader per call keeps one
// WeakMap: an object's list-ness and own keys are read once, every own key (string or symbol, enumerable or not) is
// charged and described once, and an object whose list-ness, keys or any descriptor could not be read is remembered
// as failed, so it is asked once and reads as no data. Every visit and own key, a memo hit included, is charged to
// the call's own budget; a list's length is one more step at one more level on every visit. A function, a callable
// proxy included, is never read: no trap of it runs. Past the budget or depth the reader throws the call's own stop.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn, keysOf = OBJECT.keys;
const isArray = GLOBAL.Array.isArray, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many levels may enclose a value read. */
export const MAX_DEPTH = 256;
/** How many visits, own keys, comparisons and output items one call may spend, memo hits included. */
export const MAX_VISITS = 1 << 20;
const MAX_LENGTH = 0xffffffff;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, no setter runs, and a key named
 * __proto__ stays a key. @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** @param {object} record @param {PropertyKey} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);

/** The array index `key` names (0 to 2^32 - 2), written the one way String writes it, else -1. @param {unknown} key */
function indexOf(key) {
  if (typeof key !== 'string' || key.length === 0 || key.length > 10) return -1;
  if (key.length > 1 && apply(charCodeAt, key, [0]) === 48) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const c = apply(charCodeAt, key, [i]);
    if (c < 48 || c > 57) return -1;
    index = index * 10 + (c - 48);
  }
  return index < MAX_LENGTH ? index : -1;
}

/** What a call knows of one object: `data` holds its own enumerable string-keyed data, in a record with no
 * prototype; for a list, `length` is its own data length or -1, and `items` its own items below that length in index
 * order, holes left out, made once.
 * @typedef {{ failed: boolean, list: boolean, count: number, data: Record<string, unknown>, length: number,
 *   items: unknown[] | null }} Entry */

/** @returns {Entry} */
const blank = () => /** @type {Entry} */ ({ __proto__: null, failed: false, list: false, count: 0,
  data: { __proto__: null }, length: -1, items: null });
/** What an object that could not be read is to every call: no data, and no list items. @param {boolean} list */
const unreadable = (list) => {
  const entry = blank();
  entry.failed = true;
  entry.list = list;
  entry.items = [];
  freeze(entry.items);
  freeze(entry.data);
  return freeze(entry);
};
const FAILED = unreadable(false), FAILED_LIST = unreadable(true);
/** No data: what a primitive, a function, a list read as a record, or a failed object gives. */
export const EMPTY = FAILED.data;
const NO_ITEMS = freeze({ __proto__: null, length: -1, items: FAILED.items });

/** A reader for one call: one memo, one budget and one private stop for everything it reads. `record` gives an
 * object's own data, `list` a list's own length and items, `visit` charges a value read only by `typeof`, and
 * `charge` any other work. Past MAX_VISITS steps or MAX_DEPTH levels each throws the call's own `stop`. */
export function deriveReader() {
  const memo = construct(SavedWeakMap, []);
  const budget = { __proto__: null, visits: 0 }, stop = freeze({ __proto__: null });
  /** @param {number} steps */
  const charge = (steps) => {
    budget.visits += steps;
    if (budget.visits > MAX_VISITS) throw stop;
  };
  /** @param {unknown} value @param {number} depth */
  const visit = (value, depth) => {
    charge(1);
    if (depth > MAX_DEPTH) throw stop;
    return value;
  };
  /** Every own key described once; a descriptor that cannot be read fails the whole object, as no data.
   * @param {object} value @param {PropertyKey[]} keys @param {Entry} entry */
  const describeAll = (value, keys, entry) => {
    try {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i], field = apply(describe, undefined, [value, key]);
        if (field === undefined || !has(field, 'value')) continue;
        if (entry.list && key === 'length') {
          const size = field.value;
          entry.length = typeof size === 'number' && size >>> 0 === size ? size >>> 0 : -1;
        } else if (typeof key === 'string' && has(field, 'enumerable') && field.enumerable === true) {
          put(entry.data, key, field.value);
        }
      }
      return true;
    } catch {
      return false;
    }
  };
  /** One pass over an object's own keys. @param {object} value @param {number} depth @returns {Entry} */
  const fresh = (value, depth) => {
    let list = true, ok = true;
    /** @type {PropertyKey[]} */ let keys = [];
    try {
      list = apply(isArray, undefined, [value]);
    } catch {
      ok = false;
    }
    // A list's length is one step at one more level before its keys are asked, read or not, failed or not.
    if (list) visit(undefined, depth + 1);
    if (ok) {
      try {
        keys = apply(ownKeys, undefined, [value]);
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      const failed = list ? FAILED_LIST : FAILED;
      apply(weakSet, memo, [value, failed]);
      return failed;
    }
    charge(keys.length);
    const entry = blank();
    entry.list = list;
    entry.count = keys.length;
    const failed = list ? FAILED_LIST : FAILED;
    // Seen as failed while it is read, so nothing it holds is ever half-read; kept as read once it is whole.
    apply(weakSet, memo, [value, failed]);
    if (!describeAll(value, keys, entry)) return failed;
    apply(weakSet, memo, [value, entry]);
    return entry;
  };
  /** @param {unknown} value @param {number} depth @returns {Entry | null} */
  const entryOf = (value, depth) => {
    visit(value, depth);
    if (typeof value === 'function' || value === null || typeof value !== 'object') return null;
    const known = apply(weakGet, memo, [value]);
    if (known === undefined) return fresh(value, depth);
    const seen = /** @type {Entry} */ (known);
    charge(seen.count);
    // A list's length is one more step at one more level on every visit, as on its first; it is not described again.
    if (seen.list) visit(undefined, depth + 1);
    return seen;
  };
  /** An object's own enumerable data; a list, a primitive, a function or a failed object has none.
   * @param {unknown} value @param {number} depth @returns {Record<string, unknown>} */
  const record = (value, depth) => {
    const entry = entryOf(value, depth);
    return entry === null || entry.list ? EMPTY : entry.data;
  };
  /** A list's own length and its own enumerable data items below it, in index order; holes are left out, so a list
   * with one has fewer items than its length. No list has length -1 and no items.
   * @param {unknown} value @param {number} depth @returns {{ length: number, items: unknown[] }} */
  const list = (value, depth) => {
    const entry = entryOf(value, depth);
    if (entry === null || !entry.list) return NO_ITEMS;
    if (entry.items === null) {
      /** @type {unknown[]} */ const items = [];
      // An ordinary record lists its index keys first, in ascending order, whatever order ownKeys gave.
      const keys = apply(keysOf, undefined, [entry.data]);
      for (let i = 0; i < keys.length; i++) {
        const index = indexOf(keys[i]);
        if (index < 0 || index >= entry.length) continue;
        charge(1);
        put(items, items.length, entry.data[/** @type {string} */ (keys[i])]);
      }
      entry.items = items;
    }
    return /** @type {{ length: number, items: unknown[] }} */ ({ __proto__: null, length: entry.length,
      items: entry.items });
  };
  return { __proto__: null, record, list, visit, charge, stop };
}
