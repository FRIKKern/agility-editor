// Plain-data helpers for field-schema.js, beside page code that may replace a Reflect, Object, Array, Map, JSON or
// Error member: each is taken here, at load, and called through the saved Reflect.apply. Records made here have no
// prototype, lists are arrays written by index, and nothing here reads a caller's object: only snapshots the reader
// made (field-schema-read.js) and values made from them.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedMap = Map, SavedJSON = JSON;
const SavedError = Error;
const apply = SavedReflect.apply, construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const create = SavedObject.create, hasOwn = SavedObject.hasOwn, keysOf = SavedObject.keys;
const isArray = SavedArray.isArray, stringify = SavedJSON.stringify;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set, mapHas = SavedMap.prototype.has;
const mapDelete = SavedMap.prototype.delete;
const mapSize = SavedReflect.getOwnPropertyDescriptor(SavedMap.prototype, 'size').get;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** @param {unknown[]} list @param {unknown} value */
export const push = (list, value) => put(list, list.length, value);

/** A record with no prototype. @returns {Record<string, unknown>} */
export const record = () => apply(create, undefined, [null]);

/** @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);

/** An object of ours that is no list. @param {unknown} value @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);

/** Whether a value of ours has `key` as its own. @param {unknown} value @param {string} key */
export const has = (value, key) => value !== null && typeof value === 'object'
  && apply(hasOwn, undefined, [value, key]);

/** The own value at `key` of a value of ours; none when it has no own `key`, so no prototype supplies one.
 * @param {unknown} value @param {string} key @returns {unknown} */
export const at = (value, key) => has(value, key) ? /** @type {Record<string, unknown>} */ (value)[key] : undefined;

/** A string as it is, anything else as none. @param {unknown} value */
export const text = (value) => typeof value === 'string' ? value : '';

/** A fresh list of a value of ours' own enumerable string keys. @param {object} value @returns {string[]} */
export const keys = (value) => apply(keysOf, undefined, [value]);

/** A record with no prototype holding a record's own data, but `skip`. @param {unknown} value @param {string} [skip] */
export function copyRecord(value, skip) {
  const copy = record();
  if (!isRecord(value)) return copy;
  const names = keys(value);
  for (let i = 0; i < names.length; i++) if (names[i] !== skip) put(copy, names[i], value[names[i]]);
  return copy;
}

/** @param {string} code @param {string} message @returns {never} */
export function fail(code, message) {
  const error = construct(SavedError, [message]);
  put(error, 'code', code);
  throw error;
}

/** @template V @typedef {{ order: unknown[], has: (key: unknown) => boolean, get: (key: unknown) => V | undefined,
 * set: (key: unknown, value: V) => void, drop: (key: unknown) => boolean, size: () => number }} Table */

/** A Map of ours, its methods taken at load, and the order its keys were first set in. @template V
 * @returns {Table<V>} */
export function table() {
  const map = construct(SavedMap, []);
  /** @type {unknown[]} */ const order = [];
  return /** @type {Table<V>} */ ({
    __proto__: null, order,
    /** @param {unknown} key */
    has: (key) => apply(mapHas, map, [key]),
    /** @param {unknown} key @returns {V | undefined} */
    get: (key) => apply(mapGet, map, [key]),
    /** @param {unknown} key @param {V} value */
    set(key, value) {
      if (!apply(mapHas, map, [key])) push(order, key);
      apply(mapSet, map, [key, value]);
    },
    /** @param {unknown} key */
    drop: (key) => apply(mapDelete, map, [key]),
    /** @returns {number} */
    size: () => apply(mapSize, map, []),
  });
}

/** A fresh, ordinary copy of a value of ours, records and lists alike. Where `origin` names the caller's object a
 * snapshot was read from, that object is kept as it is. @template T @param {T} value
 * @param {(value: object) => unknown} [origin] @returns {T} */
export function clone(value, origin) {
  if (value === null || typeof value !== 'object') return value;
  const kept = origin === undefined ? undefined : origin(value);
  if (kept !== undefined) return /** @type {T} */ (kept);
  const list = isList(value), copy = list ? [] : {};
  const names = keys(value);
  for (let i = 0; i < names.length; i++) {
    put(copy, list ? +names[i] : names[i], clone(/** @type {Record<string, unknown>} */ (value)[names[i]], origin));
  }
  return /** @type {T} */ (copy);
}

/** The JSON text of a snapshot, written with JSON.stringify taken at load and used on strings and numbers only.
 * @param {unknown} value @returns {string} */
export function serialize(value) {
  if (value === null || typeof value !== 'object') return apply(stringify, SavedJSON, [value]);
  let text = '';
  if (isList(value)) {
    for (let i = 0; i < value.length; i++) text += (i > 0 ? ',' : '') + serialize(value[i]);
    return `[${text}]`;
  }
  const names = keys(value);
  for (let i = 0; i < names.length; i++) {
    text += `${i > 0 ? ',' : ''}${apply(stringify, SavedJSON, [names[i]])}:${serialize(value[names[i]])}`;
  }
  return `{${text}}`;
}

/** A stable merge sort into a fresh list. @template T @param {T[]} list @param {(a: T, b: T) => number} order
 * @returns {T[]} */
export function sorted(list, order) {
  /** @type {T[]} */ let from = [];
  for (let i = 0; i < list.length; i++) push(from, list[i]);
  for (let width = 1; width < from.length; width *= 2) {
    /** @type {T[]} */ const to = [];
    for (let start = 0; start < from.length; start += 2 * width) {
      const middle = start + width < from.length ? start + width : from.length;
      const end = start + 2 * width < from.length ? start + 2 * width : from.length;
      let a = start, b = middle;
      while (a < middle || b < end) {
        if (b >= end || (a < middle && order(from[a], from[b]) <= 0)) push(to, from[a++]);
        else push(to, from[b++]);
      }
    }
    from = to;
  }
  return from;
}

/** The renames and ledger of options read as JSON, the ledger an empty list unless they name one.
 * @param {unknown} opts */
export function merged(opts) {
  const all = record();
  put(all, 'ledger', []);
  const names = isRecord(opts) ? keys(opts) : [];
  for (let i = 0; i < names.length; i++) put(all, names[i], at(opts, names[i]));
  const renames = has(all, 'renames') ? all.renames : record();
  return { __proto__: null, renames, plain: isRecord(renames), ledger: all.ledger };
}
