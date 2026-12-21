// What the email dark-mode plan and audit read from their caller: the spec, its blocks, their token pairs and client
// samples, each object described once per call as own data. One key list and one descriptor per key: no getter,
// setter or prototype member runs or supplies a value, and an accessor is read as ACCESSOR. An object met twice, or
// passed as both pairs, is read once. A revoked or throwing proxy, or an object with another prototype, is no data.
// Every built-in is taken at load, so a page that later replaces one changes nothing read here.

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const prototypeOf = Reflect.getPrototypeOf, define = Reflect.defineProperty, hasOwn = Object.hasOwn;
const isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const OBJECT_PROTOTYPE = Object.prototype, ARRAY_PROTOTYPE = Array.prototype;
const SavedWeakMap = WeakMap, weakGet = WeakMap.prototype.get, weakSet = WeakMap.prototype.set;
const weakHas = WeakMap.prototype.has;

/** The value an own accessor reads as: no field check accepts it. */
export const ACCESSOR = Symbol('accessor');

/** @typedef {{ list: boolean, data: Record<string, unknown>, indexes: number, keys: number }} Read */
/** @typedef {(value: unknown) => Read | null} Reader */

/** Defines `value` at `key` as plain data: the descriptor has no prototype, and no setter runs.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** An array index, written the one way String writes it, else -1. @param {string} key */
function indexOf(key) {
  const index = +key;
  return apply(isSafeInteger, undefined, [index]) && index >= 0 && index < 0xffffffff && '' + index === key
    ? index : -1;
}

/** One pass over a plain object's or array's own string keys, each described once, into a record with no prototype.
 * @param {object} value @param {boolean} list @returns {Read} */
function readOnce(value, list) {
  /** @type {Record<string, unknown>} */ const data = { __proto__: null };
  const keys = apply(ownKeys, undefined, [value]);
  let indexes = 0, count = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    // On a list every listed key counts, a symbol or a key with no descriptor too, so none passes as an extra.
    if (list) count += 1;
    if (typeof key !== 'string') continue;
    const field = apply(describe, undefined, [value, key]);
    if (field === undefined) continue;
    if (!list) count += 1;
    if (list && indexOf(key) >= 0) indexes += 1;
    put(data, key, apply(hasOwn, undefined, [field, 'value']) ? field.value : ACCESSOR);
  }
  return /** @type {Read} */ (/** @type {unknown} */ ({ __proto__: null, list, data, indexes, keys: count }));
}

/** A reader for one call: it reads each object once and gives the same read for it again. A plain record has the
 * Object prototype or none; a plain list has the Array prototype. Anything else, or a trap's throw, is null.
 * @returns {Reader} */
export function reader() {
  const memo = new SavedWeakMap();
  return (value) => {
    if (value === null || typeof value !== 'object') return null;
    if (apply(weakHas, memo, [value])) return apply(weakGet, memo, [value]);
    /** @type {Read | null} */ let read = null;
    try {
      const prototype = apply(prototypeOf, undefined, [value]);
      const list = apply(isArray, undefined, [value]);
      const plain = list ? prototype === ARRAY_PROTOTYPE : prototype === OBJECT_PROTOTYPE || prototype === null;
      if (plain) read = readOnce(value, list);
    } catch {
      read = null;
    }
    apply(weakSet, memo, [value, read]);
    return read;
  };
}

/** A plain record's own data, or null. @param {Reader} read @param {unknown} value */
export function recordOf(read, value) {
  const own = read(value);
  return own && !own.list ? own.data : null;
}

/** A plain list's own items, by index, when its own data `length` is exactly the indexes it holds and it has no other
 * own key; else null. @param {Reader} read @param {unknown} value */
export function listOf(read, value) {
  const own = read(value);
  if (!own || !own.list) return null;
  const length = own.data.length;
  if (typeof length !== 'number' || !apply(isSafeInteger, undefined, [length]) || length < 0 ||
    length > 0xffffffff || own.indexes !== length || own.keys !== length + 1) return null;
  for (let i = 0; i < length; i += 1) if (!apply(hasOwn, undefined, [own.data, i])) return null;
  return own.data;
}
