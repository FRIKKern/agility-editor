// What field-suggest.js reads from a caller's state, block or field, as own data, with every built-in taken at load.
// A reader lists each object's own keys once and describes each key once, into a copy memoised in one WeakMap per
// call, so an object met twice (an alias, a shared chain, the same object in two places) is read once. Records copy
// onto a null prototype, so a planted Object.prototype member never supplies a value. A list copies only when its own
// `length` is a whole number from 0 to 2^32 - 1 and its own keys are exactly that many index data keys below it plus
// `length`: a hole, an extra or a symbol key, an accessor item or a lying length makes it no value. A getter never
// runs, and an object a trap makes unreadable (a revoked or throwing proxy) copies as no value. An object met inside
// its own copy (a cycle) copies as no value there. Every value met and every own key listed counts one step against
// STEPS, and a copy nests at most DEPTH deep: past either the call refuses with a RangeError, never a partial answer.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedWeakMap = WeakMap, SavedRangeError = RangeError, SavedTypeError = TypeError;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor, ownKeys = SavedReflect.ownKeys;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn, freeze = SavedObject.freeze;
const isArray = SavedArray.isArray, isInteger = SavedNumber.isInteger;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;

/** How many values and own keys one call may read from its caller. */
export const STEPS = 250000;
/** How deep a copy may nest. */
export const DEPTH = 512;

/** An empty record with no prototype, shared and frozen. */
export const EMPTY = freeze(create(null));

/** A TypeError of ours, made by the saved constructor. @param {string} message @returns {never} */
export function refuse(message) {
  throw construct(SavedTypeError, [`field suggestions: ${message}`]);
}

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => put(list, list.length, value);

/** Array.isArray, but a revoked proxy is no list. @param {unknown} value @returns {value is unknown[]} */
export function isList(value) {
  try {
    return apply(isArray, undefined, [value]);
  } catch {
    return false;
  }
}

/** A record: an object that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** A copied record, or EMPTY for anything else. @param {unknown} value @returns {Record<string, unknown>} */
export const record = (value) => isRecord(value) ? value : EMPTY;

/** Whether `value` has its own `key`, by the saved hasOwn. @param {object} value @param {PropertyKey} key */
export const owns = (value, key) => apply(hasOwn, undefined, [value, key]);

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** @param {object} value @returns {PropertyKey[] | null} */
function keysOf(value) {
  try {
    return apply(ownKeys, undefined, [value]);
  } catch {
    return null;
  }
}

/** @param {object} value @param {PropertyKey} key @returns {{ entry: PropertyDescriptor | undefined } | null} */
function entryOf(value, key) {
  try {
    return /** @type {{ entry: PropertyDescriptor | undefined }} */ ({ __proto__: null,
      entry: apply(describe, undefined, [value, key]) });
  } catch {
    return null;
  }
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** A per-call reader. `copy` copies a caller's value as own data, charging STEPS; `named` says whether a copied
 * record's source had an own string key, data or not (an accessor or a cut value is named yet not copied). */
export function reader() {
  /** @type {WeakMap<object, unknown>} */ const copies = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, boolean>} */ const open = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, number>} */ const heights = construct(SavedWeakMap, []);
  /** @type {WeakMap<object, string[]>} */ const names = construct(SavedWeakMap, []);
  let steps = 0, height = 0;
  /** @param {number} count */
  function charge(count) {
    steps += count;
    if (steps > STEPS) throw construct(SavedRangeError, [`field suggestions: the state is over ${STEPS} reads`]);
  }
  /** @param {number} depth */
  function tooDeep(depth) {
    if (depth > DEPTH) throw construct(SavedRangeError, [`field suggestions: the state nests over ${DEPTH} deep`]);
  }
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    charge(1);
    height = 0;
    if (typeof value === 'undefined' || typeof value === 'function') return undefined;
    if (value === null || typeof value !== 'object') return value;
    if (apply(weakGet, open, [value]) === true) return undefined;
    if (apply(weakHas, copies, [value])) {
      const tall = apply(weakGet, heights, [value]) ?? 0;
      tooDeep(depth + tall - 1);
      height = tall;
      return apply(weakGet, copies, [value]);
    }
    tooDeep(depth);
    const listed = isList(value), keys = keysOf(value);
    if (keys === null) return keep(value, undefined);
    charge(keys.length);
    /** @type {(PropertyDescriptor | undefined)[]} */ const entries = [];
    for (let i = 0; i < keys.length; i++) {
      const read = entryOf(value, keys[i]);
      if (read === null) return keep(value, undefined);
      put(entries, i, read.entry);
    }
    const items = listed ? itemsOf(keys, entries) : null;
    if (listed && items === null) return keep(value, undefined);
    /** @type {unknown[] | Record<string, unknown>} */ const to = listed ? [] : create(null);
    /** @type {string[]} */ const own = [];
    keep(value, to);
    apply(weakSet, open, [value, true]);
    let tallest = 0;
    if (items !== null) {
      for (let i = 0; i < items.length; i++) {
        put(to, i, copy(items[i], depth + 1));
        if (height > tallest) tallest = height;
      }
    } else {
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i], entry = entries[i];
        if (typeof key !== 'string') continue;
        push(own, key);
        if (!isData(entry) || /** @type {PropertyDescriptor} */ (entry).enumerable !== true) continue;
        const from = /** @type {PropertyDescriptor} */ (entry).value, item = copy(from, depth + 1);
        // A value the copy cannot hold (a function, a cut cycle, an unreadable object) leaves its key out: named, not
        // own, so no reader takes it for an own undefined.
        if (item !== undefined || from === undefined) put(to, key, item);
        if (height > tallest) tallest = height;
      }
      apply(weakSet, names, [to, own]);
    }
    apply(weakSet, open, [value, false]);
    apply(weakSet, heights, [value, tallest + 1]);
    height = tallest + 1;
    return to;
  }
  /** @param {object} value @param {unknown} to */
  function keep(value, to) {
    apply(weakSet, copies, [value, to]);
    return to;
  }
  return {
    /** @param {unknown} value */
    copy: (value) => copy(value, 0),
    /** @param {Record<string, unknown>} copied @param {string} key */
    named(copied, key) {
      const own = apply(weakGet, names, [copied]);
      for (let i = 0; own !== undefined && i < own.length; i++) if (own[i] === key) return true;
      return false;
    },
    /** The own string keys of a copied record's source. @param {Record<string, unknown>} copied @returns {string[]} */
    keys: (copied) => apply(weakGet, names, [copied]) ?? [],
  };
}

/** The list's own items in index order when its keys and length agree exactly, else null.
 * @param {PropertyKey[]} keys @param {(PropertyDescriptor | undefined)[]} entries */
function itemsOf(keys, entries) {
  let length = -1, at = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  if (at >= 0 && isData(entries[at])) length = /** @type {PropertyDescriptor} */ (entries[at]).value;
  if (!apply(isInteger, undefined, [length]) || length < 0 || length > 0xffffffff) return null;
  if (keys.length !== length + 1) return null;
  /** @type {unknown[]} */ const items = [];
  let indexes = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexOf(keys[i]), entry = entries[i];
    if (index < 0 || index >= length || !isData(entry)) return null;
    put(items, index, /** @type {PropertyDescriptor} */ (entry).value);
    indexes++;
  }
  return indexes === length ? items : null;
}
