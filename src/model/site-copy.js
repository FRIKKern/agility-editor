// A site copied as JSON data for readSite (site.js), read only through own descriptors and built-ins taken at load.
// A list's length is its own data `length`, never what a `get` trap answers: its own keys must be exactly `length`
// and each index below it, and each index is read once, so a proxy cannot hide trailing holes behind a short length.
// A record's keys are copied in code-unit order. What a trap throws is never touched: a fresh error takes its place.

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect, NUMBER = GLOBAL.Number;
const apply = REFLECT.apply, construct = REFLECT.construct, describe = REFLECT.getOwnPropertyDescriptor;
const defineOwn = REFLECT.defineProperty, ownKeys = REFLECT.ownKeys, protoOf = REFLECT.getPrototypeOf;
const hasOwn = GLOBAL.Object.hasOwn, isArray = GLOBAL.Array.isArray;
const OBJECT_PROTO = GLOBAL.Object.prototype, ARRAY_PROTO = GLOBAL.Array.prototype;
const isFinite = NUMBER.isFinite, isSafeInteger = NUMBER.isSafeInteger, toNumber = NUMBER, toText = GLOBAL.String;
const SavedSet = GLOBAL.Set, SavedError = GLOBAL.Error;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add, setDelete = SavedSet.prototype.delete;
const slice = GLOBAL.String.prototype.slice, freeze = GLOBAL.Object.freeze;

/** @typedef {(path: string, message: string) => never} Invalid */
/** A path as copySite's caller gets it: its own `slice` is the String.prototype.slice taken at load.
 * @typedef {{ readonly slice: (start: number) => string }} SitePath */

/** @param {object} target @param {string} key @param {unknown} value */
function put(target, key, value) {
  defineOwn(target, key, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }));
}

/** One read of a value that may be a proxy; a trap that throws becomes a fresh error.
 * @template T @param {() => T} get @returns {T} */
function read(get) {
  try {
    return get();
  } catch {
    throw construct(SavedError, ['cannot be read as JSON data']);
  }
}

/** Whether `key` is a canonical index below `length`. @param {string} key @param {number} length */
function isIndexBelow(key, length) {
  const index = toNumber(key);
  return isSafeInteger(index) && index >= 0 && index < length && toText(index) === key;
}

/** The own keys, all strings, in code-unit order. @param {(string | symbol)[]} keys @returns {string[]} */
function sortedNames(keys) {
  /** @type {string[]} */ const names = [];
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]);
    let at = names.length;
    put(names, toText(at), key);
    while (at > 0 && names[at - 1] > key) {
      names[at] = names[at - 1];
      at--;
    }
    names[at] = key;
  }
  return names;
}

/** The list's own length, when its own keys are exactly `length` and each index below it.
 * @param {object} list @param {(string | symbol)[]} keys @param {string} path @param {Invalid} invalid */
function listLength(list, keys, path, invalid) {
  const found = read(() => describe(list, 'length'));
  const length = found !== undefined && hasOwn(found, 'value') ? found.value : -1;
  // The length is checked before any arithmetic: it may be an object whose coercion throws.
  if (!isSafeInteger(length) || length < 0 || keys.length !== length + 1) invalid(path, 'expected a dense list');
  let sawLength = false;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === 'length' && !sawLength) sawLength = true;
    else if (!isIndexBelow(/** @type {string} */ (keys[i]), length)) {
      invalid(path, 'expected a dense list');
    }
  }
  return length;
}

/**
 * `value` copied as acyclic JSON data, or what `invalid` throws for the first place it is not. `invalid` gets the
 * path as a SitePath, so cutting it calls no String.prototype member that page code may have replaced.
 * @param {unknown} value @param {string} path @param {(path: SitePath, message: string) => never} invalid
 * @returns {unknown}
 */
export function copySite(value, path, invalid) {
  return copyValue(value, path, (at, message) => invalid(pathOf(at), message), construct(SavedSet, []));
}

/** @param {string} text @returns {SitePath} */
const pathOf = (text) => freeze({ __proto__: null,
  slice: (/** @type {number} */ start) => /** @type {string} */ (apply(slice, text, [start])) });

/** @param {unknown} value @param {string} path @param {Invalid} invalid @param {Set<unknown>} ancestors
 * @returns {unknown} */
function copyValue(value, path, invalid, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && isFinite(value)) return value === 0 ? 0 : value;
  if (typeof value !== 'object') return invalid(path, 'expected acyclic JSON data');
  const list = read(() => isArray(value));
  const proto = read(() => protoOf(value));
  const plain = list ? proto === ARRAY_PROTO : proto === OBJECT_PROTO || proto === null;
  if (!plain || apply(setHas, ancestors, [value])) invalid(path, 'expected acyclic JSON data');
  const keys = read(() => ownKeys(value));
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') invalid(path, 'expected string keys');
  const length = list ? listLength(value, keys, path, invalid) : 0;
  const names = list ? null : sortedNames(keys);
  apply(setAdd, ancestors, [value]);
  /** @type {object} */ const copy = list ? [] : {};
  for (let i = 0; i < (names ? names.length : length); i++) {
    const key = names ? names[i] : toText(i);
    const found = read(() => describe(value, key));
    if (found === undefined || found.enumerable !== true || !hasOwn(found, 'value')) {
      invalid(path, 'expected enumerable data properties');
    }
    put(copy, key, copyValue(found.value, `${path}.${key}`, invalid, ancestors));
  }
  apply(setDelete, ancestors, [value]);
  return copy;
}
