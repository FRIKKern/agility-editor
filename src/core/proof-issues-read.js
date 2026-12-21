// Proof laws, findings, blocks and field titles come from a judge bundle and a stored draft, beside page code that may
// hand over a proxy, plant a getter or a prototype member, or replace a built-in. A reader reads each value once per
// call (an alias met twice is read once, by a saved WeakMap): its keys, a list's length and each own data property,
// one descriptor each. No getter runs, Object.prototype and Array.prototype supply nothing, and a trap that throws
// or a revoked proxy reads as no data. Every built-in is taken here, at load, and called through the saved
// Reflect.apply or Reflect.construct; no loop iterates, spreads or destructures input.

const apply = Reflect.apply, construct = Reflect.construct, defineProperty = Reflect.defineProperty;
const ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const isArray = Array.isArray, SavedArray = Array, create = Object.create, hasOwn = Object.hasOwn;
const isInteger = Number.isInteger, isFiniteNumber = Number.isFinite, MAX_LENGTH = 0xffffffff;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const weakHas = WeakMap.prototype.has, SavedMap = Map, mapGet = Map.prototype.get, mapSet = Map.prototype.set;
const mapHas = Map.prototype.has, exec = RegExp.prototype.exec, slice = String.prototype.slice;
const trim = String.prototype.trim, lower = String.prototype.toLowerCase;

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{ list: boolean, data: Data, length: number }} Read */
/** @typedef {ReturnType<typeof reader>} Reader */

/** Defines `value` at `key` as plain data. The descriptor has no prototype, and defining runs no setter.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** @param {object} record @param {string} key */
export const has = (record, key) => apply(hasOwn, undefined, [record, key]);
/** The record's own `key`: a key it lacks is undefined, whatever its prototype holds.
 * @param {unknown} record @param {string} key @returns {unknown} */
export const own = (record, key) => record !== null && typeof record === 'object' && has(record, key)
  ? /** @type {Data} */ (record)[key] : undefined;
/** @returns {Data} */
export const blank = () => apply(create, undefined, [null]);
/** @template T @returns {T[]} */
export const newList = () => /** @type {T[]} */ (construct(SavedArray, []));
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** @returns {Map<unknown, unknown>} */
export const newMap = () => construct(SavedMap, []);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapLookup = (map, key) => apply(mapGet, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key */
export const mapHolds = (map, key) => apply(mapHas, map, [key]);
/** @param {Map<unknown, unknown>} map @param {unknown} key @param {unknown} value */
export const mapPut = (map, key, value) => { apply(mapSet, map, [key, value]); };
/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text */
export const lowered = (text) => apply(lower, text, []);
/** @param {unknown} value @returns {value is number} */
export const finite = (value) => apply(isFiniteNumber, undefined, [value]);
/** A string, number, boolean, bigint, null or undefined: a value a sentence can show without calling anything.
 * @param {unknown} value */
export const plain = (value) => value === null || (typeof value !== 'object' && typeof value !== 'function'
  && typeof value !== 'symbol');

/** An array index below 2^32 - 1, written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key;
}

/** One read of a record or a list. A list is null when its length is no whole number in [0, 2^32 - 1], when it has
 * a hole, an accessor item or an index at or past its length, or when it has more or fewer index keys than its
 * length; so is a value a trap makes unreadable. The index keys are counted before one item is read, so a huge empty
 * length is refused at once. @param {object} value @returns {Read | null} */
function readOwn(value) {
  try {
    const list = apply(isArray, undefined, [value]);
    const keys = apply(ownKeys, undefined, [value]);
    let length = -1;
    if (list) {
      const entry = apply(describe, undefined, [value, 'length']);
      if (entry === undefined || !has(entry, 'value')) return null;
      length = entry.value;
      if (!apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH) return null;
      let count = 0;
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== 'string' || !isIndex(key)) continue;
        if (+key >= length) return null;
        count++;
      }
      if (count !== length) return null;
    }
    const data = blank();
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || (list && key === 'length')) continue;
      const entry = apply(describe, undefined, [value, key]);
      const index = list && isIndex(key);
      if (entry === undefined || !has(entry, 'value')) {
        if (index) return null;
        continue;
      }
      if (entry.enumerable === true || index) put(data, key, entry.value);
    }
    return { list, data, length };
  } catch {
    return null;
  }
}

/** A reader for one call: a value met twice, through an alias, is read once.
 * @returns {{ record: (value: unknown) => Data | null, list: (value: unknown) => unknown[] | null,
 *   deep: (value: unknown) => unknown }} */
export function reader() {
  const seen = construct(SavedWeakMap, []), copies = construct(SavedWeakMap, []);
  /** @param {unknown} value @returns {Read | null} */
  const read = (value) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return null;
    if (apply(weakHas, seen, [value])) return apply(weakGet, seen, [value]);
    const got = readOwn(/** @type {object} */ (value));
    apply(weakSet, seen, [value, got]);
    return got;
  };
  return {
    /** The value's own enumerable data in a record with no prototype; null for a list, a non-object or an
     * unreadable value. */
    record(value) {
      const got = read(value);
      return got === null || got.list ? null : got.data;
    },
    /** The list's items in index order, in a fresh array; null for anything else. */
    list(value) {
      const got = read(value);
      if (got === null || !got.list) return null;
      /** @type {unknown[]} */ const items = newList();
      for (let i = 0; i < got.length; i++) append(items, got.data[`${i}`]);
      return items;
    },
    /** A copy of the value and all it holds, records with no prototype and lists as fresh arrays, each read once
     * (an alias or a cycle gives the same copy). An unreadable value, or one nested past 64 levels, is undefined. */
    deep(value) {
      return copy(value, 0);
    },
  };
  /** @param {unknown} value @param {number} depth @returns {unknown} */
  function copy(value, depth) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
    if (apply(weakHas, copies, [value])) return apply(weakGet, copies, [value]);
    const got = depth < 64 ? read(value) : null;
    if (got === null) return undefined;
    /** @type {Data | unknown[]} */ const out = got.list ? newList() : blank();
    apply(weakSet, copies, [value, out]);
    const keys = apply(ownKeys, undefined, [got.data]);
    for (let i = 0; i < keys.length; i++) {
      const key = /** @type {string} */ (keys[i]);
      put(out, key, copy(got.data[key], depth + 1));
    }
    return out;
  }
}

/** The value's own data, read once, as a record with no prototype (empty for anything unreadable).
 * @param {unknown} value */
export const ownData = (value) => reader().record(value) ?? blank();

/** A copy, with no prototype, of the record's own string keys whose values are plain; every other value is left out,
 * so a sentence never turns an object into text. @param {Data} data */
export function plainCopy(data) {
  const copy = blank();
  const keys = apply(ownKeys, undefined, [data]);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key === 'string' && plain(data[key])) put(copy, key, data[key]);
  }
  return copy;
}

/** The failed laws as given, their count, and each one's own data, read once by `read`.
 * @param {Reader} read @param {unknown} laws */
export function failedLaws(read, laws) {
  /** @type {unknown[]} */ const failed = newList();
  /** @type {Record<string, unknown>[]} */ const facts = newList();
  const list = read.list(laws) ?? newList();
  let count = 0;
  for (let i = 0; i < list.length; i++) {
    const data = read.record(list[i]);
    if (data === null || data.status !== 'fail') continue;
    append(failed, list[i]);
    append(facts, data);
    const measured = data.measured;
    if (finite(measured) && measured > 0) count += measured;
  }
  return { failed, count, facts };
}

/** A deep copy of each readable record of a list (see `deep`); none for anything else.
 * @param {Reader} read @param {unknown} value */
export function records(read, value) {
  /** @type {Record<string, unknown>[]} */ const out = newList();
  const list = read.list(value) ?? newList();
  for (let i = 0; i < list.length; i++) {
    if (read.record(list[i]) !== null) append(out, /** @type {Data} */ (read.deep(list[i])));
  }
  return out;
}

/** "at 320 px wide", "at 320 and 390 px wide". @param {readonly unknown[]} widths */
export function atWidths(widths) {
  const last = widths.length - 1;
  if (last < 0) return '';
  let list = `${widths[0]}`;
  for (let i = 1; i < last; i++) list += `, ${widths[i]}`;
  if (last > 0) list += ` and ${widths[last]}`;
  return ` at ${list} px wide`;
}
