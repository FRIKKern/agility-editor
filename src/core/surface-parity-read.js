// What surface-parity.js reads from a Web document, a projection and its options, as own data, with every built-in it
// calls taken at load. Each object is read once per call: its own keys listed once and each key described once, into a
// raw snapshot kept in one WeakMap memo that every argument shares, so an object handed twice (or aliased inside) is
// read once. A record snapshots onto a null prototype, so a planted Object.prototype member never supplies a value, and
// a getter never runs. A list reads only when its own `length` is a whole number from 0 to 2^32 - 1 and its own keys
// (symbols included) are exactly that many index keys below it plus `length`, each one data: a hole, an extra key, an
// accessor or a lying length makes it no list. An object a trap makes unreadable (a revoked or throwing proxy) reads as
// neither. The memo holds raw reads only: walks over them keep their own ancestors, depth and step budget.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number, SavedString = String;
const SavedWeakMap = WeakMap, SavedWeakSet = WeakSet, SavedMath = Math;
export const apply = SavedReflect.apply, construct = SavedReflect.construct;
const define = SavedReflect.defineProperty, ownKeys = SavedReflect.ownKeys;
const describe = SavedReflect.getOwnPropertyDescriptor, hasOwn = SavedObject.hasOwn, create = SavedObject.create;
const freeze = SavedObject.freeze, isArray = SavedArray.isArray;
export const isInteger = SavedNumber.isInteger, max = SavedMath.max;
const isSafeInteger = SavedNumber.isSafeInteger, trim = SavedString.prototype.trim;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set, weakHas = SavedWeakMap.prototype.has;
const setAdd = SavedWeakSet.prototype.add, setHas = SavedWeakSet.prototype.has;
const setDelete = SavedWeakSet.prototype.delete;

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ items: unknown[] | null, data: Data | null }} Snapshot */

/** An empty record with no prototype, shared and frozen. @type {Data} */
export const EMPTY = freeze(create(null));

/** A fresh record with no prototype. @template [T=unknown] @returns {Record<string, T>} */
export const newRecord = () => apply(create, undefined, [null]);

/** Defines `value` at `key` as plain data: no prototype setter runs and an inherited `get` cannot make it mixed.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @template T @param {T[]} list @param {T} value */
export const append = (list, value) => put(list, list.length, value);

/** Whether `value` is a string with more than spaces in it, by the saved trim. @param {unknown} value
 * @returns {value is string} */
export const nonEmpty = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

/** A fresh WeakSet of objects being walked, with its saved members. */
export function ancestors() {
  /** @type {WeakSet<object>} */ const open = construct(SavedWeakSet, []);
  return {
    /** @param {object} value */ has: (value) => apply(setHas, open, [value]),
    /** @param {object} value */ add: (value) => { apply(setAdd, open, [value]); },
    /** @param {object} value */ drop: (value) => { apply(setDelete, open, [value]); },
  };
}

/** A fresh WeakMap of answers already known for an object, with its saved members. */
export function answers() {
  /** @type {WeakMap<object, boolean>} */ const known = construct(SavedWeakMap, []);
  return {
    /** @param {object} value @returns {boolean | undefined} */ get: (value) => apply(weakGet, known, [value]),
    /** @param {object} value @param {boolean} answer */ set: (value, answer) => {
      apply(weakSet, known, [value, answer]);
    },
  };
}

/** An array index written the one way String writes it, else -1. @param {PropertyKey} key */
function indexOf(key) {
  if (typeof key !== 'string') return -1;
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key ? index : -1;
}

/** @param {PropertyDescriptor | undefined} entry */
const isData = (entry) => entry !== undefined && apply(hasOwn, undefined, [entry, 'value']);

/** The items of a list whose own keys and length agree exactly, else null.
 * @param {PropertyKey[]} keys @param {(PropertyDescriptor | undefined)[]} entries */
function listItems(keys, entries) {
  let at = -1, length = -1;
  for (let i = 0; i < keys.length; i++) if (keys[i] === 'length') at = i;
  const size = at < 0 ? undefined : entries[at];
  if (size !== undefined && isData(size)) length = size.value;
  if (!apply(isSafeInteger, undefined, [length]) || length < 0 || length > 0xffffffff || keys.length !== length + 1)
    return null;
  /** @type {unknown[]} */ const items = [];
  let indexes = 0;
  for (let i = 0; i < keys.length; i++) {
    if (i === at) continue;
    const index = indexOf(keys[i]), entry = entries[i];
    if (index < 0 || index >= length || entry === undefined || !isData(entry)) return null;
    put(items, index, entry.value);
    indexes++;
  }
  return indexes === length ? items : null;
}

/** A snapshot with no prototype. @param {unknown[] | null} items @param {Data | null} data @returns {Snapshot} */
const shot = (items, data) => /** @type {Snapshot} */ ({ __proto__: null, items, data });

/** One object's own keys and descriptors, each read once; null when a trap throws or it is a revoked proxy.
 * @param {object} value @returns {Snapshot} */
function snapshot(value) {
  try {
    const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
    /** @type {(PropertyDescriptor | undefined)[]} */ const entries = [];
    for (let i = 0; i < keys.length; i++) put(entries, i, apply(describe, undefined, [value, keys[i]]));
    if (list) return shot(listItems(keys, entries), null);
    const data = newRecord();
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i], entry = entries[i];
      if (typeof key === 'string' && entry !== undefined && entry.enumerable === true && isData(entry))
        put(data, key, entry.value);
    }
    return shot(null, data);
  } catch {
    return shot(null, null);
  }
}

/** A per-call reader: each object read once into its snapshot, shared by every argument of the call. */
export function reader() {
  /** @type {WeakMap<object, Snapshot>} */ const memo = construct(SavedWeakMap, []);
  /** @param {unknown} value @returns {Snapshot | null} */
  function read(value) {
    if (value === null || typeof value !== 'object') return null;
    if (apply(weakHas, memo, [value])) return apply(weakGet, memo, [value]);
    const found = snapshot(value);
    apply(weakSet, memo, [value, found]);
    return found;
  }
  return {
    /** A list's items, or null for anything that is not exactly a list. @param {unknown} value */
    list: (value) => read(value)?.items ?? null,
    /** A record's own data, or null for a list, a primitive or an unreadable object. @param {unknown} value */
    data: (value) => read(value)?.data ?? null,
  };
}

/** @typedef {ReturnType<typeof reader>} Reader */
