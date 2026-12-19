// The stored-section reader's reads of caller data (migrate-section.js). Every built-in is taken here, at load, and
// called through the saved Reflect.apply, so page code that replaces an Array, Object, String or WeakMap member, or
// plants a key on Object.prototype or Array.prototype, decides nothing. Caller data is read once per call: each value
// by one ownKeys and one descriptor per key, a list's length by its own descriptor, and a value met again (an alias)
// from the copy already made, never from the caller. Lookups are records with no prototype.
const GLOBAL = globalThis;
const SavedReflect = GLOBAL.Reflect, SavedObject = GLOBAL.Object, SavedArray = GLOBAL.Array;
const { apply, construct, ownKeys, defineProperty: define, getPrototypeOf: protoOf } = SavedReflect;
const { getOwnPropertyDescriptor: describe, hasOwn, create } = SavedObject;
const isArray = SavedArray.isArray, ARRAY = SavedArray.prototype, OBJECT = SavedObject.prototype;
const sortList = ARRAY.sort, isFinite = GLOBAL.Number.isFinite, SavedWeakMap = GLOBAL.WeakMap;
const wmGet = SavedWeakMap.prototype.get, wmSet = SavedWeakMap.prototype.set;
const slice = GLOBAL.String.prototype.slice, charCodeAt = GLOBAL.String.prototype.charCodeAt;
const MAX_LENGTH = 0xffffffff;

/** Calls a built-in taken at load. @param {Function} fn @param {unknown} self @param {unknown[]} args */
export const call = (fn, self, args) => apply(fn, self, args);

/** A record with no prototype, so a key planted on Object.prototype is never one of its keys.
 * @returns {Record<string, unknown>} */
export const record = () => call(create, undefined, [null]);

/** Whether `key` is an own key of `target`. @param {object} target @param {string} key */
export const owns = (target, key) => call(hasOwn, undefined, [target, key]);

/** Defines `value` at `key` as plain data: no setter, index setter or __proto__ sees it.
 * @param {object} target @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  call(define, undefined, [target, key, entry]);
}

/** Appends `value` to a list of ours. @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** The own data value at `key` of a value this reader made (a copy or a finding list): one descriptor, so nothing
 * inherited is read and no accessor runs. @param {unknown} value @param {string | number} key @returns {unknown} */
export function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  const entry = call(describe, undefined, [value, key]);
  return entry === undefined ? undefined : entry.value;
}

/** A record of this reader's copy: an object that is no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecordCopy = (value) => value !== null && typeof value === 'object'
  && !call(isArray, undefined, [value]);

/** Whether `value` is a list. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => call(isArray, undefined, [value]);

/** The own keys of a value of ours, a list's length left out. @param {object} value @returns {string[]} */
export function keysOf(value) {
  const keys = call(ownKeys, undefined, [value]), list = isList(value);
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] === 'string' && !(list && keys[i] === 'length'))
    append(out, keys[i]);
  return out;
}

/** The list sorted in place by the saved sort. @template T @param {T[]} list @param {(a: T, b: T) => number} by */
export const sortBy = (list, by) => call(sortList, list, [by]);

/** `path` without its leading `section` and the dot after it. @param {string} path */
export function relative(path) {
  const rest = call(slice, path, [0, 7]) === 'section' ? call(slice, path, [7]) : path;
  return call(charCodeAt, rest, [0]) === 46 ? call(slice, rest, [1]) : rest;
}

/** The list index `key` names, or -1 when it names none. @param {string} key */
function indexOf(key) {
  if (key.length < 1 || key.length > 10 || (key.length > 1 && call(charCodeAt, key, [0]) === 48)) return -1;
  let index = 0;
  for (let i = 0; i < key.length; i++) {
    const digit = call(charCodeAt, key, [i]) - 48;
    if (digit < 0 || digit > 9) return -1;
    index = index * 10 + digit;
  }
  return index;
}

/** A deep copy of a value this reader made, for a value the caller gave twice: the copies share nothing.
 * @param {unknown} value @returns {unknown} */
function clone(value) {
  if (value === null || typeof value !== 'object') return value;
  const copy = isList(value) ? [] : {}, keys = keysOf(value);
  for (let i = 0; i < keys.length; i++) put(copy, keys[i], clone(own(value, keys[i])));
  return copy;
}

/** @typedef {{ copy: object, done: boolean }} Copied */
/** @typedef {(path: string, message: string) => never} Corrupt */

/** A fresh memo of the values copied in one read. @returns {WeakMap<object, Copied>} */
export const memo = () => construct(SavedWeakMap, []);

/** The length of a list read from its own descriptor, checked against its own keys: an integer to 2^32 - 1, every
 * other own key an index below it, and as many indexes as the length says; else -1.
 * @param {object} value @param {readonly (string | symbol)[]} keys */
function denseLength(value, keys) {
  const entry = call(describe, undefined, [value, 'length']);
  const length = entry !== undefined && call(hasOwn, undefined, [entry, 'value']) ? entry.value : -1;
  if (typeof length !== 'number' || length !== length - (length % 1) || length < 0 || length > MAX_LENGTH) return -1;
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === 'length') continue;
    const index = indexOf(/** @type {string} */ (keys[i]));
    if (index < 0 || index >= length) return -1;
    count++;
  }
  return count === length ? length : -1;
}

/**
 * Stored JSON data copied in the input's own key order: own enumerable data properties only, entries defined, never
 * assigned, so no getter or setter runs and a "__proto__" key stays a key. A cycle, a getter, a hole, a symbol key or
 * a value that is no JSON is `corrupt` at its path. A value is entered in `seen` before its entries are read, so a
 * cycle is found and an alias is copied from the copy already made.
 * @param {unknown} value @param {string} path @param {WeakMap<object, Copied>} seen @param {Corrupt} corrupt
 * @returns {unknown}
 */
export function copyStored(value, path, seen, corrupt) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && call(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  const met = /** @type {Copied | undefined} */ (call(wmGet, seen, [value]));
  if (met !== undefined) return met.done ? clone(met.copy) : corrupt(path, 'expected acyclic JSON data');
  const list = isList(value);
  const object = /** @type {object} */ (value);
  const proto = value !== null && typeof value === 'object' ? call(protoOf, undefined, [object]) : undefined;
  if (list ? proto !== ARRAY : proto !== OBJECT && proto !== null) corrupt(path, 'expected acyclic JSON data');
  const keys = call(ownKeys, undefined, [object]);
  for (let i = 0; i < keys.length; i++) if (typeof keys[i] !== 'string') corrupt(path, 'expected string keys');
  const length = list ? denseLength(object, keys) : keys.length;
  if (length < 0) corrupt(path, 'expected a dense list');
  const copy = list ? [] : {};
  const entry = /** @type {Copied} */ (/** @type {unknown} */ (record()));
  put(entry, 'copy', copy);
  put(entry, 'done', false);
  call(wmSet, seen, [object, entry]);
  for (let i = 0; i < length; i++) {
    const key = list ? `${i}` : /** @type {string} */ (keys[i]);
    const field = call(describe, undefined, [object, key]);
    if (field === undefined || field.enumerable !== true || !call(hasOwn, undefined, [field, 'value'])) {
      corrupt(path, 'expected enumerable data properties');
    }
    put(copy, key, copyStored(field.value, `${path}.${key}`, seen, corrupt));
  }
  put(entry, 'done', true);
  return copy;
}
