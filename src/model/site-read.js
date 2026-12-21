// The reads site.js makes, beside page code that may plant a key on Object.prototype or Array.prototype, or replace a
// global or a prototype member. Every built-in is taken here, once, as the module loads, and called through the
// saved Reflect.apply. A value is read by its own data descriptor: no getter or proxy trap result is read twice, no
// prototype supplies a field, and a trap that throws reads as nothing. Lists are walked by index, never iterated:
// a list site.js spreads is handed over with its own iterator (spreadable).
import { denseLength } from './site-redirects.js';

export { denseLength };

const GLOBAL = globalThis;
const REFLECT = GLOBAL.Reflect, OBJECT = GLOBAL.Object, NUMBER = GLOBAL.Number;
const DATE = GLOBAL.Date, STRING = GLOBAL.String;
export const apply = REFLECT.apply;
const construct = REFLECT.construct, describe = REFLECT.getOwnPropertyDescriptor;
const defineOwn = REFLECT.defineProperty, ownKeys = REFLECT.ownKeys, protoOf = REFLECT.getPrototypeOf;
const hasOwn = OBJECT.hasOwn, OBJECT_PROTO = OBJECT.prototype;
export const freeze = OBJECT.freeze;
const toNumber = NUMBER, isFinite = NUMBER.isFinite;
const SavedSet = GLOBAL.Set, SavedWeakSet = GLOBAL.WeakSet;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const weakAdd = SavedWeakSet.prototype.add, weakDelete = SavedWeakSet.prototype.delete;
const trim = STRING.prototype.trim, exec = GLOBAL.RegExp.prototype.exec;
const utc = DATE.UTC, parseDate = DATE.parse;
const setUTCFullYear = DATE.prototype.setUTCFullYear, getUTCMonth = DATE.prototype.getUTCMonth;
const getUTCDate = DATE.prototype.getUTCDate, ITERATOR = GLOBAL.Symbol.iterator;

/** A data property descriptor with no prototype, so no `get`, `set` or `value` on Object.prototype is read.
 * @param {unknown} value @returns {PropertyDescriptor} */
const entry = (value) => /** @type {PropertyDescriptor} */ (
  { __proto__: null, value, writable: true, enumerable: true, configurable: true });

/** The own data descriptor of `value` at `key`, or undefined: no object, no such key, an accessor and a trap that
 * throws all read as nothing. @param {unknown} value @param {string | number} key */
export function slot(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const found = describe(value, key);
    return found !== undefined && hasOwn(found, 'value') ? found : undefined;
  } catch {
    return undefined;
  }
}

/** The own data value of `value` at `key`, or undefined. @param {unknown} value @param {string | number} key
 * @returns {unknown} */
export function own(value, key) {
  const found = slot(value, key);
  return found === undefined ? undefined : found.value;
}

/** Whether `value` has an own data property `key`. @param {unknown} value @param {string} key */
export const owns = (value, key) => slot(value, key) !== undefined;

/** A dense list's own values, each index read once by its descriptor, or null for anything else. A list that a
 * trap makes unreadable part-way is null too. @param {unknown} value @returns {unknown[] | null} */
export function readList(value) {
  const length = denseLength(value);
  if (length < 0) return null;
  /** @type {unknown[]} */ const values = [];
  for (let i = 0; i < length; i++) {
    const found = slot(value, i);
    if (found === undefined) return null;
    push(values, found.value);
  }
  return values;
}

/** Whether `value` is an object whose prototype is Object.prototype or null. A trap that throws makes it none, or
 * throws when `raise` is true. @param {unknown} value @param {boolean} [raise]
 * @returns {value is Record<string, unknown>} */
export function isPlainObject(value, raise = false) {
  if (value === null || typeof value !== 'object') return false;
  let proto;
  try {
    proto = protoOf(value);
  } catch (error) {
    if (raise) throw error;
    return false;
  }
  return proto === OBJECT_PROTO || proto === null;
}

/** Appends `value` as an own data property, so no setter on Array.prototype runs. @template T @param {T[]} list
 * @param {T} value */
export function push(list, value) {
  defineOwn(list, list.length, entry(value));
}

/** Sets `key` on `target` as an own data property. @param {object} target @param {string} key @param {unknown} value */
export function put(target, key, value) {
  defineOwn(target, key, entry(value));
}

/** Whether `list` (a dense list of `length`) holds `value` at an own index.
 * @param {unknown} list @param {number} length @param {unknown} value */
export function holds(list, length, value) {
  for (let i = 0; i < length; i++) if (own(list, i) === value) return true;
  return false;
}

/** `list` (a dense list the caller made) as an iterable with its own iterator and `next`, so a spread of it reads
 * neither Array.prototype's iterator nor its `next`. @template T @param {T[]} list @returns {Iterable<T>} */
export function spreadable(list) {
  const iterate = () => {
    let i = 0;
    const next = () => (i < list.length ? { __proto__: null, value: list[i++], done: false }
      : { __proto__: null, value: undefined, done: true });
    return { __proto__: null, next };
  };
  return /** @type {Iterable<T>} */ (/** @type {unknown} */ ({ __proto__: null, [ITERATOR]: iterate }));
}

/** The own keys of `record` that `isKey` takes, and their values, behind own functions: no Set method runs.
 * @template {string} K @template V @param {Partial<Record<K, V>>} record @param {(key: unknown) => key is K} isKey */
export function keyed(record, isKey) {
  /** @param {unknown} key @returns {key is K} */
  const has = (key) => isKey(key) && owns(record, key);
  return freeze({ __proto__: null, has, id: (/** @type {K} */ key) => record[key] });
}

/** A new Set from the constructor taken at load, with its methods bound to the saved has and add. */
export function makeSet() {
  const set = construct(SavedSet, []);
  return freeze({
    __proto__: null,
    set: /** @type {Set<string>} */ (set),
    has: (/** @type {unknown} */ value) => /** @type {boolean} */ (apply(setHas, set, [value])),
    add: (/** @type {unknown} */ value) => { apply(setAdd, set, [value]); },
  });
}

/** A WeakSet from the constructor taken at load, behind the saved add and delete. */
export function makeWeakSet() {
  const set = construct(SavedWeakSet, []);
  return freeze({
    __proto__: null,
    add: (/** @type {object} */ value) => { apply(weakAdd, set, [value]); },
    delete: (/** @type {unknown} */ value) => /** @type {boolean} */ (apply(weakDelete, set, [value])),
  });
}

/** The own string keys of `record` in code-unit order, as Object.keys(record).sort() gives for plain JSON data.
 * @param {object} record @returns {string[]} */
export function sortedKeys(record) {
  /** @type {string[]} */ const keys = [];
  let all;
  try {
    all = ownKeys(record);
  } catch {
    return keys;
  }
  for (let i = 0; i < all.length; i++) {
    const key = all[i];
    if (typeof key !== 'string') continue;
    const found = slot(record, key);
    if (found !== undefined && found.enumerable === true) push(keys, key);
  }
  return sortNames(keys);
}

/** `names` in code-unit order by a bottom-up merge sort: n log n compares, whatever order the names come in.
 * Each pass appends to a fresh list as own data. @param {string[]} names @returns {string[]} */
export function sortNames(names) {
  let from = names;
  for (let width = 1; width < from.length; width *= 2) {
    /** @type {string[]} */ const to = [];
    for (let lo = 0; lo < from.length; lo += 2 * width) {
      const mid = lo + width < from.length ? lo + width : from.length;
      const end = mid + width < from.length ? mid + width : from.length;
      let a = lo, b = mid;
      while (a < mid || b < end) push(to, b >= end || (a < mid && from[a] <= from[b]) ? from[a++] : from[b++]);
    }
    from = to;
  }
  return from;
}

/** Whether `value` is a string with a character other than white space. @param {unknown} value
 * @returns {value is string} */
export const hasText = (value) => typeof value === 'string' && apply(trim, value, []).length > 0;

// W3C Datetime as sitemaps take it: a day, or a day and a time to the minute or second with a zone.
const LASTMOD = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-][01]\d:[0-5]\d))?$/;

/** A real day, and a real instant when it has a time. @param {unknown} value */
function isLastmod(value) {
  const m = typeof value === 'string' ? apply(exec, LASTMOD, [value]) : null;
  if (m === null) return false;
  const y = toNumber(m[1]), mo = toNumber(m[2]), d = toNumber(m[3]);
  const day = construct(DATE, [utc(2000, mo - 1, d)]);
  apply(setUTCFullYear, day, [y]);
  return apply(getUTCMonth, day, []) === mo - 1 && apply(getUTCDate, day, []) === d && isFinite(parseDate(m[0]));
}

/** A page's draft, noindex and lastmod findings. @param {Record<string, unknown>} page @param {string} at
 * @param {(code: string, path: string, message: string) => void} add */
export function checkFlags(page, at, add) {
  const draft = own(page, 'draft'), noindex = own(page, 'noindex');
  if (draft !== undefined && typeof draft !== 'boolean') add('draft', `${at}.draft`, 'draft is true or false');
  if (noindex !== undefined && typeof noindex !== 'boolean') {
    add('noindex', `${at}.noindex`, 'noindex is true or false');
  }
  const lastmod = own(page, 'lastmod');
  if (lastmod !== undefined && !isLastmod(lastmod)) {
    add('lastmod', `${at}.lastmod`, 'lastmod is a W3C date, such as 2026-12-16 or 2026-12-16T09:30:00Z');
  }
}
