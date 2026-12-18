// The own-data reader mail-widths.js reads a layout through. Each (object, key), prototype and key list is asked once
// per call, and every read spends one of a million: an accessor is refused unrun, a non-enumerable key is no field,
// and a proxy's throwing trap is refused as data, its own error never passed on. Built-ins are taken at load.

const describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, hasOwn = Object.hasOwn;
const getPrototypeOf = Object.getPrototypeOf, ownKeys = Reflect.ownKeys, apply = Reflect.apply;
const ObjectPrototype = Object.prototype, ArrayPrototype = Array.prototype, isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger, min = Math.min, SavedMap = Map, mapGet = Map.prototype.get;
const mapSet = Map.prototype.set, SavedString = String, SavedTypeError = TypeError, SavedRangeError = RangeError;
const PROTO = Symbol('prototype'), KEYS = Symbol('keys'), MAX_ENTRIES = 65535, BUDGET = 1000000;

/** @typedef {(value: object, key: PropertyKey, ask: () => any) => any} Ask */

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
export const put = (target, key, value) => define(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));
/** @param {object} list @param {unknown} value */
export const push = (list, value) => put(list, /** @type {any[]} */ (list).length, value);
const notData = (/** @type {string} */ path) => new SavedTypeError(`${path} needs own data properties`);

/** A reader for one call: each (object, key), prototype and key list is asked once, and every read, cached or not,
 * spends one of a million. A trap's throw is never passed on. @returns {Ask} */
export function reader() {
  const seen = new SavedMap();
  let spent = 0;
  return (value, key, ask) => {
    // Every read counts, a shared object's too, so a list shared by many columns cannot expand without end.
    if ((spent += 1) > BUDGET) throw new SavedRangeError(`layout must have at most ${BUDGET} values`);
    let keys = apply(mapGet, seen, [value]);
    if (keys === undefined) apply(mapSet, seen, [value, (keys = new SavedMap())]);
    let entry = apply(mapGet, keys, [key]);
    if (entry === undefined) {
      entry = { __proto__: null, ok: true, value: undefined };
      try {
        entry.value = ask();
      } catch {
        entry.ok = false;
      }
      apply(mapSet, keys, [key, entry]);
    }
    return entry;
  };
}

/** The own data at `key`, undefined when absent or, unless `any`, not enumerable; an accessor or a trap's throw is
 * refused. @param {Ask} ask @param {object} value @param {PropertyKey} key @param {string} path @returns {unknown} */
function ownData(ask, value, key, path, any = false) {
  const { ok, value: entry } = ask(value, key, () => describe(value, key));
  if (!ok || (entry !== undefined && !hasOwn(entry, 'value'))) throw notData(path);
  return entry !== undefined && (any || entry.enumerable === true) ? entry.value : undefined;
}

/** @param {Ask} ask @param {object} value @param {string} path @param {string} message */
function protoOf(ask, value, path, message) {
  const { ok, value: proto } = ask(value, PROTO, () => getPrototypeOf(value));
  if (!ok) throw new SavedTypeError(`${path} ${message}`);
  return proto;
}

/** @param {Ask} ask @param {object} value @param {string} path @returns {readonly PropertyKey[]} */
function keysOf(ask, value, path) {
  const { ok, value: keys } = ask(value, KEYS, () => ownKeys(value));
  if (!ok) throw notData(path);
  return keys;
}

/** @param {unknown} value */
function listLike(value) {
  try {
    return isArray(value);
  } catch {
    return null;
  }
}

/** @param {Ask} ask @param {unknown} value @param {string} path @returns {Record<PropertyKey, unknown>} */
export function readRecord(ask, value, path) {
  const plain = value !== null && typeof value === 'object' && listLike(value) === false;
  const proto = plain ? protoOf(ask, value, path, 'must be a plain object') : undefined;
  if (!plain || (proto !== ObjectPrototype && proto !== null)) {
    throw new SavedTypeError(`${path} must be a plain object`);
  }
  const fields = { __proto__: null }, keys = keysOf(ask, value, path);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    put(fields, key, ownData(ask, value, key, `${path}.${typeof key === 'symbol' ? SavedString(key) : key}`));
  }
  return fields;
}

/** @param {Ask} ask @param {unknown} value @param {string} path @param {number} least @param {number} [most] */
export function readList(ask, value, path, least, most = MAX_ENTRIES) {
  const list = value !== null && typeof value === 'object' && listLike(value) === true;
  if (!list || protoOf(ask, value, path, 'must be an array with the standard prototype') !== ArrayPrototype) {
    throw new SavedTypeError(`${path} must be an array with the standard prototype`);
  }
  const length = /** @type {number} */ (ownData(ask, value, 'length', path, true));
  const cap = min(most, MAX_ENTRIES);
  if (!isSafeInteger(length) || length < 0 || length < least || length > cap) {
    throw new SavedRangeError(`${path} must have between ${least} and ${cap} entries`);
  }
  if (keysOf(ask, value, path).length !== length + 1) throw new SavedTypeError(`${path} must be a dense array`);
  const items = [];
  for (let i = 0; i < length; i++) {
    const { ok, value: entry } = ask(value, i, () => describe(value, i));
    if (!ok || (entry !== undefined && !hasOwn(entry, 'value'))) throw notData(`${path}[${i}]`);
    if (entry === undefined || entry.enumerable !== true) throw new SavedTypeError(`${path} must be a dense array`);
    put(items, i, entry.value);
  }
  return items;
}
