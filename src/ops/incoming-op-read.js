// What incoming-op.js reads from its caller: a list of ops, each op and its siteStyles slot, as own data, once per
// call, with every built-in taken here at load and called through the saved Reflect.apply. One reader per call keeps
// one WeakMap: an object's list-ness and own keys are read once, every own key (string or symbol, enumerable or not)
// is described once into a record with no prototype, and an object whose list-ness or keys could not be read is
// remembered as failed, so it is asked once. Every visit and own key, a memo hit included, is charged to the call's
// own budget; a list's length is one more step at one more level, and its keys are checked against its length before
// any item is described. A function, a callable proxy included, is never read: no trap of it runs.

const GLOBAL = globalThis, REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, ownKeys = REFLECT.ownKeys, describe = REFLECT.getOwnPropertyDescriptor;
const define = REFLECT.defineProperty, freeze = OBJECT.freeze, hasOwn = OBJECT.hasOwn;
const isArray = GLOBAL.Array.isArray, isSafeInteger = GLOBAL.Number.isSafeInteger;
const charCodeAt = GLOBAL.String.prototype.charCodeAt;
const SavedWeakMap = GLOBAL.WeakMap, weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;

/** How many levels may enclose a value read. */
export const MAX_DEPTH = 256;
/** How many visits and own keys one call may read, memo hits included. */
export const MAX_VISITS = 1 << 20;
const MAX_LENGTH = 0xffffffff;

/** @typedef {{ ok: boolean, has: boolean, value: unknown }} Slot */
/** What a call knows of one object: `failed` when its list-ness or keys could not be read; `bad` counts own keys
 * that are accessors or whose descriptor could not be read; for a list, `length` is its own data length or -1, and
 * `stray` is true when an own key is an index at or past that length or an accessor that is no index.
 * @typedef {{ failed: boolean, list: boolean, count: number, slots: Record<PropertyKey, Slot>, bad: number,
 *   length: number, stray: boolean, checked: boolean }} Entry */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}
/** @param {object} record @param {PropertyKey} key */
const has = (record, key) => apply(hasOwn, undefined, [record, key]);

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

/** @returns {Entry} */
const blank = () => /** @type {Entry} */ ({ __proto__: null, failed: false, list: false, count: 0,
  slots: { __proto__: null }, bad: 0, length: -1, stray: false, checked: false });
/** What an object that could not be read is to every call: a list when its list-ness could not be read either, as
 * a list of ops that cannot be read is refused as one. @param {boolean} list */
const unreadable = (list) => {
  const entry = blank();
  entry.failed = true;
  entry.list = list;
  freeze(entry.slots);
  return freeze(entry);
};
const UNREADABLE = unreadable(false), UNREADABLE_LIST = unreadable(true);

/** @param {boolean} ok @param {boolean} held @param {unknown} value */
const made = (ok, held, value) => /** @type {Slot} */ ({ __proto__: null, ok, has: held, value });

/** One own key, described once: an accessor or a descriptor trap that throws is `ok: false`, and what it threw is
 * never touched. @param {object} value @param {PropertyKey} key @returns {Slot} */
function slotOf(value, key) {
  try {
    const field = apply(describe, undefined, [value, key]);
    if (field === undefined) return made(true, false, undefined);
    return has(field, 'value') ? made(true, true, field.value) : made(false, true, undefined);
  } catch {
    return made(false, true, undefined);
  }
}

/** A reader for one call: one memo, one budget and one private stop for everything it reads. `entry` gives an
 * object's own keys and values, or null for a primitive or a function; `visit` charges a value read only by `typeof`.
 * Past MAX_VISITS steps or MAX_DEPTH levels both throw the call's own `stop`, which no other call ever sees. */
export function opReader() {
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
  /** @param {object} value @param {Entry} entry @param {PropertyKey} key */
  const learn = (value, entry, key) => {
    const slot = slotOf(value, key);
    if (!slot.ok) entry.bad++;
    put(entry.slots, key, slot);
    return slot;
  };
  /** One pass over an object's own keys; a list's length first, its keys checked before any item is described.
   * @param {object} value @param {number} depth @returns {Entry} */
  const fresh = (value, depth) => {
    let list = true;
    /** @type {PropertyKey[]} */ let keys;
    try {
      list = apply(isArray, undefined, [value]);
      keys = apply(ownKeys, undefined, [value]);
    } catch {
      const failed = list ? UNREADABLE_LIST : UNREADABLE;
      apply(weakSet, memo, [value, failed]);
      return failed;
    }
    charge(keys.length);
    const entry = blank();
    entry.list = list;
    entry.count = keys.length;
    apply(weakSet, memo, [value, entry]);
    if (list) {
      visit(undefined, depth + 1);
      const size = learn(value, entry, 'length').value;
      entry.length = size !== undefined && isSafeInteger(size) && /** @type {number} */ (size) >= 0
        && /** @type {number} */ (size) <= MAX_LENGTH ? /** @type {number} */ (size) : -1;
      for (let i = 0; i < keys.length; i++) {
        const index = indexOf(keys[i]);
        if (index >= 0 && index >= entry.length) entry.stray = true;
      }
      if (entry.stray || entry.length < 0) return entry;
    }
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (list && key === 'length') continue;
      const slot = learn(value, entry, key);
      if (list && !slot.ok && indexOf(key) < 0) entry.stray = true;
    }
    return entry;
  };
  /** @param {unknown} value @param {number} depth @returns {Entry | null} */
  const entry = (value, depth) => {
    visit(value, depth);
    if (typeof value === 'function' || value === null || typeof value !== 'object') return null;
    const known = apply(weakGet, memo, [value]);
    if (known !== undefined) {
      const seen = /** @type {Entry} */ (known);
      charge(seen.count);
      // A list's length is one more step at one more level on every visit, as on its first; it is not described again.
      if (seen.list && !seen.failed) visit(undefined, depth + 1);
      return seen;
    }
    return fresh(value, depth);
  };
  /** An entry's own slot for `key`, or none. @param {Entry} of @param {PropertyKey} key @returns {Slot | undefined} */
  const slot = (of, key) => (has(of.slots, key) ? of.slots[key] : undefined);
  return { __proto__: null, entry, visit, slot, stop };
}
