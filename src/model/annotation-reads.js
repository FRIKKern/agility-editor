// Review annotations and snapshots come from storage, and from page code that may hand over a proxy, plant a getter or
// a prototype member, or replace a built-in. A reader reads each value once per call: its prototype, its keys, a list's
// length and each own enumerable data property, one descriptor each. No getter runs, Object.prototype and
// Array.prototype supply nothing, and a trap that throws or a revoked proxy reads as no data. Every built-in is taken
// here, at load, and called through the saved Reflect.apply or Reflect.construct; no loop iterates or spreads input.

const apply = Reflect.apply, construct = Reflect.construct, defineProperty = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor, protoOf = Reflect.getPrototypeOf;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger, create = Object.create;
const hasOwn = Object.hasOwn, freezeObject = Object.freeze, trim = String.prototype.trim;
const OBJECT = Object.prototype, ARRAY = Array.prototype, SavedArray = Array, SavedMap = Map, SavedSet = Set;
const mapGet = Map.prototype.get, mapSet = Map.prototype.set, mapHas = Map.prototype.has;
const setAdd = Set.prototype.add, setHas = Set.prototype.has;

/** The refusal every review check throws, taken at load so a page that replaces TypeError changes none. */
export const Refusal = TypeError;

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ list: boolean, data: Data, length: number, items: number }} Read */

/** Defines `value` at `key` as plain data. The descriptor has no prototype, and defining runs no setter.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** @template T @param {T} value @returns {Readonly<T>} */
export const freeze = (value) => /** @type {Readonly<T>} */ (apply(freezeObject, undefined, [value]));

/** Whether the value is a string with more than white space, by the saved trim. @param {unknown} value
 * @returns {value is string} */
export const hasText = (value) => typeof value === 'string' && apply(trim, value, []) !== '';

/** A fresh empty list. @template T @returns {T[]} */
export const newList = () => /** @type {T[]} */ (construct(SavedArray, []));

/** Puts `value` after the list's last item, defined so an Array.prototype setter never sees it.
 * @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** The record's own `key`, by the saved hasOwn: a key it lacks is undefined, whatever Object.prototype holds.
 * @param {object} record @param {string} key @returns {unknown} */
export const ownValue = (record, key) =>
  apply(hasOwn, undefined, [record, key]) ? record[/** @type {keyof object} */ (key)] : undefined;

/** @returns {Map<unknown, unknown>} */
export const newMap = () => construct(SavedMap, []);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapHolds = (map, key) => apply(mapHas, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapLookup = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => { apply(mapSet, map, [key, value]); };
/** @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @param {Set<unknown>} set @param {unknown} key */
export const setHolds = (set, key) => apply(setHas, set, [key]);
/** @param {Set<unknown>} set @param {unknown} key */
export const setPut = (set, key) => { apply(setAdd, set, [key]); };

/** An array index below 2^32 - 1, written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && `${index}` === key;
}

/** One read of a plain record (prototype Object.prototype or none) or a plain list: anything else, or a value a trap
 * makes unreadable, is null. @param {unknown} value @returns {Read | null} */
function readOwn(value) {
  if (value === null || typeof value !== 'object') return null;
  try {
    const list = apply(isArray, undefined, [value]);
    const proto = apply(protoOf, undefined, [value]);
    if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) return null;
    const keys = apply(ownKeys, undefined, [value]);
    /** @type {Data} */ const data = apply(create, undefined, [null]);
    let length = -1, items = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [value, key]);
      if (entry === undefined || !apply(hasOwn, undefined, [entry, 'value'])) continue;
      if (list && key === 'length') length = entry.value;
      else if (entry.enumerable === true) {
        put(data, key, entry.value);
        if (list && isIndex(key)) items++;
      }
    }
    return { list, data, length, items };
  } catch {
    return null;
  }
}

/** @type {Data} */
const NONE = freeze(apply(create, undefined, [null]));

/** A reader for one call: a value met twice, through an alias, is read once.
 * @returns {{ record: (value: unknown) => Data, list: (value: unknown) => unknown[] | null | undefined }} */
export function readsOnce() {
  const seen = newMap();
  /** @param {unknown} value @returns {Read | null} */
  const read = (value) => {
    if (value === null || typeof value !== 'object') return null;
    if (mapHolds(seen, value)) return /** @type {Read | null} */ (mapLookup(seen, value));
    const got = readOwn(value);
    mapPut(seen, value, got);
    return got;
  };
  return {
    /** The value's own data; a list, anything not a plain record, or an unreadable value has none. */
    record(value) {
      const got = read(value);
      return got !== null && !got.list ? got.data : NONE;
    },
    /** The list's own items in index order; undefined for no list, null for one that is unreadable, has a hole or an
     * accessor item, or whose length is no whole number. */
    list(value) {
      if (value === null || typeof value !== 'object') return undefined;
      const got = read(value);
      if (got !== null && !got.list) return undefined;
      const length = got === null ? -1 : got.length;
      // As many index keys as the length, no fewer (a hole) and no more (a length that hides an item).
      if (!apply(isSafeInteger, undefined, [length]) || length < 0 || got.items !== length) return null;
      /** @type {unknown[]} */ const items = construct(SavedArray, [length]);
      for (let i = 0; i < length; i++) {
        if (!apply(hasOwn, undefined, [got.data, `${i}`])) return null;
        put(items, i, got.data[`${i}`]);
      }
      return items;
    },
  };
}
