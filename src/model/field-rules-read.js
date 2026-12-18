// The one read of the schema and values a field-rules pass is built from. It runs beside page code that may
// replace a Reflect, Object, Array, Number, String or RegExp member, or plant a getter, setter or key on
// Object.prototype or Array.prototype, so every built-in it uses is taken here, at load, and called through the
// saved Reflect.apply. Each object's keys are read once per call and each key's descriptor once: no getter runs,
// no prototype supplies a value, and a proxy cannot answer twice. A list's own `length` must be a whole number
// from 0 to 2^32 - 1 and its own keys exactly the indices 0 to length - 1 plus `length`, so a proxy cannot hide
// items behind a short length. A trap that throws makes that value unreadable, and what it threw is never touched.
const Reflect_ = Reflect, Object_ = Object, Array_ = Array, Number_ = Number;
const apply = Reflect_.apply, construct = Reflect_.construct;
const defineProperty = Reflect_.defineProperty, ownKeys = Reflect_.ownKeys;
const describe = Reflect_.getOwnPropertyDescriptor, protoOf = Reflect_.getPrototypeOf;
const SavedWeakMap = WeakMap, SavedWeakSet = WeakSet;
const weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const weakHas = WeakSet.prototype.has, weakAdd = WeakSet.prototype.add;
const hasOwn = Object_.hasOwn, isArray = Array_.isArray, isInteger = Number_.isInteger;
const OBJECT = Object_.prototype;
const MAX_LENGTH = 0xffffffff;

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** The own data of a value read once: `data` holds every own string-keyed data property (no prototype).
 * `hasAccessor` is true when any own string key is a getter or setter instead of plain data.
 * @typedef {{ data: Record<string, unknown>, keys: string[], readable: boolean, list: boolean,
 *   accessorIndex: boolean, lengthData: boolean, hasAccessor: boolean }} Snapshot */

/** @type {WeakMap<object, Snapshot> | null} */ let memo = null;
let depth = 0;

/** Runs `read` with one memo for the whole call, nested calls included. @template T @param {() => T} read
 * @returns {T} */
export function oneCall(read) {
  if (depth++ === 0) memo = construct(SavedWeakMap, []);
  try {
    return read();
  } finally {
    if (--depth === 0) memo = null;
  }
}

/** An array index written the one way String writes it. @param {string} key */
function isIndex(key) {
  const index = +key;
  return apply(isInteger, undefined, [index]) && index >= 0 && index < MAX_LENGTH && `${index}` === key;
}

/** `value` read once: whether it is a list, then its keys, then each key's descriptor. @param {object} value
 * @returns {Snapshot} */
function snapshot(value) {
  const known = memo === null ? undefined : apply(weakGet, memo, [value]);
  if (known !== undefined) return known;
  /** @type {Snapshot} */
  let read = { data: { __proto__: null }, keys: [], readable: false, list: false, accessorIndex: false,
    lengthData: false, hasAccessor: false };
  try {
    const list = apply(isArray, undefined, [value]), all = apply(ownKeys, undefined, [value]);
    /** @type {Record<string, unknown>} */ const data = { __proto__: null };
    /** @type {string[]} */ const keys = [];
    let accessorIndex = false, lengthData = false, hasAccessor = false;
    for (let i = 0; i < all.length; i++) {
      const key = all[i];
      if (typeof key !== 'string') continue;
      const slot = apply(describe, undefined, [value, key]);
      if (slot === undefined) continue;
      if (!apply(hasOwn, undefined, [slot, 'value'])) {
        hasAccessor = true;
        accessorIndex = accessorIndex || isIndex(key);
        continue;
      }
      put(data, key, slot.value);
      put(keys, keys.length, key);
      if (key === 'length') lengthData = true;
    }
    read = { data, keys, readable: true, list, accessorIndex, lengthData, hasAccessor };
  } catch {
    // Unreadable: no data, and no list.
  }
  if (memo !== null) apply(weakSet, memo, [value, read]);
  return read;
}

/** Whether `value` is a plain record: a non-null object with `Object.prototype` or no prototype, and no list.
 * A proxy that throws on `getPrototypeOf` is read as no record. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  try {
    if (apply(isArray, undefined, [value])) return false;
    const proto = apply(protoOf, undefined, [value]);
    return proto === OBJECT || proto === null;
  } catch {
    return false;
  }
}

/** `value` read once as own data; a value that is no record, or one a trap makes unreadable, has none.
 * @param {unknown} value @returns {Record<string, unknown>} */
export function readRecord(value) {
  if (!isRecord(value)) return { __proto__: null };
  const read = snapshot(value);
  return read.readable ? read.data : { __proto__: null };
}

/** Whether `value` is a record with only plain data properties: no accessors on its own keys, no trap that
 * throws. @param {unknown} value */
export function isPureRecord(value) {
  if (!isRecord(value)) return false;
  const read = snapshot(value);
  return read.readable && !read.hasAccessor;
}

/** The own enumerable data value at `key` on `record`: never a getter, never a prototype key, and a trap that
 * throws gives undefined. @param {unknown} record @param {string} key */
export function ownValue(record, key) {
  if (record === null || typeof record !== 'object') return undefined;
  const read = snapshot(record);
  return read.readable && apply(hasOwn, undefined, [read.data, key]) ? read.data[key] : undefined;
}

/** `value` read once as a dense list, or null when it is no list, its own length is no whole number from 0 to
 * 2^32 - 1, an index is missing, an accessor, or at or past that length, or a trap throws. The own keys must be
 * exactly 'length' plus every index below it, so a proxy cannot hide items behind a short length.
 * @param {unknown} value @returns {{ length: number, items: Record<string, unknown> } | null} */
export function readList(value) {
  if (value === null || typeof value !== 'object') return null;
  const read = snapshot(value);
  if (!read.readable || !read.list || read.accessorIndex || !read.lengthData) return null;
  const length = read.data.length;
  if (typeof length !== 'number' || !apply(isInteger, undefined, [length]) || length < 0 || length > MAX_LENGTH)
    return null;
  let indexes = 0;
  for (let i = 0; i < read.keys.length; i++) {
    const key = read.keys[i];
    if (key === 'length') continue;
    if (!isIndex(key) || +key >= length) return null;
    indexes++;
  }
  return indexes === length && read.keys.length === length + 1 ? { length, items: read.data } : null;
}

/** The list's item at `index`; a hole is undefined. @param {{ items: Record<string, unknown> }} list
 * @param {number} index */
export const itemAt = (list, index) => list.items[`${index}`];

/** The ancestors a running walk has entered; a cycle is left out. */
let activeAncestors = /** @type {WeakSet<object> | null} */ (null);

/** Runs `walk` with `value` on the active-ancestor stack, so a cycle is detected. @template T
 * @param {object} value @param {() => T} walk @returns {T | undefined} */
export function withAncestor(value, walk) {
  const owned = activeAncestors === null;
  if (owned) activeAncestors = construct(SavedWeakSet, []);
  if (apply(weakHas, activeAncestors, [value])) return undefined;
  apply(weakAdd, activeAncestors, [value]);
  try {
    return walk();
  } finally {
    if (owned) activeAncestors = null;
  }
}
