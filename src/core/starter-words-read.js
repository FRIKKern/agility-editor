// What starter-words.js reads from a block, a list of blocks and a list of notes, as own data with every built-in
// taken at module load. A record is described once per call into a copy with no prototype; a list's items are its
// own data below its own `length`, holes left out as `[value].flat()` leaves them. No getter, setter or prototype
// member runs or supplies a value, and a revoked or throwing proxy is no data. Links are read through URL and its
// `href` and `hostname` getters as they were at load, and no value is coerced to a string unless it is a primitive.
// A call reads at most MAX_DEPTH levels and MAX_STEPS objects and keys; past either, the rest is left out.
import { isList } from '../model/own-data.js';

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const describe = Reflect.getOwnPropertyDescriptor, ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn;
const create = Object.create, toText = String, isSafe = Number.isSafeInteger;
// The embed packager loads the bundle in a sandbox with no URL; there a link reads as its trimmed text.
const SavedURL = typeof URL === 'function' ? URL : undefined, SavedSet = Set, SavedWeakMap = WeakMap;
const memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set, memoHas = WeakMap.prototype.has;
const trimText = String.prototype.trim, charCodeAt = String.prototype.charCodeAt;
const mapGet = Map.prototype.get, setHas = Set.prototype.has, setAdd = Set.prototype.add;
const hrefOf = /** @type {() => string} */ (SavedURL && describe(SavedURL.prototype, 'href')?.get);
const hostOf = /** @type {() => string} */ (SavedURL && describe(SavedURL.prototype, 'hostname')?.get);

/** Levels below the value a call starts from; deeper objects are left out, so no input overflows the stack. */
const MAX_DEPTH = 64;
/** Objects and keys one call reads; past this the rest is left out, so no input makes a call hang. */
const MAX_STEPS = 1 << 18;
/** The memo key of a call's spent steps: private to this module, so no input can be it. */
const SPENT = apply(create, undefined, [null]);

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}

/** Appends `value` to a list we made, with no setter on Array.prototype run. @param {unknown[]} list
 * @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);

/** A fresh record with no prototype. @returns {Record<string, unknown>} */
export const blank = () => apply(create, undefined, [null]);

/** Spends `count` of the call's steps, even past MAX_STEPS, so keys read once are paid for once; false past it.
 * @param {Memo} seen @param {number} count */
function spend(seen, count) {
  const next = /** @type {number} */ (apply(memoGet, seen, [SPENT]) ?? 0) + count;
  apply(memoSet, seen, [SPENT, next]);
  return next <= MAX_STEPS;
}

/** Each own enumerable data property of an object, described once, into a record with no prototype, and a list's
 * own `length`; null when a trap throws or its keys would pass the call's steps. @param {object} value
 * @param {boolean} list @param {Memo} [seen] @returns {Record<string, unknown> | null} */
function ownEntries(value, list, seen) {
  const data = blank();
  try {
    const keys = apply(ownKeys, undefined, [value]);
    if (seen !== undefined && !spend(seen, keys.length)) return null;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [value, key]);
      if (entry !== undefined && apply(hasOwn, undefined, [entry, 'value'])
        && (entry.enumerable === true || (list && key === 'length'))) put(data, key, entry.value);
    }
    return data;
  } catch {
    return null;
  }
}

/** An array length: a safe integer from 0 to 2^32 - 1; any other value makes a list unreadable.
 * @param {unknown} value @returns {value is number} */
const isLength = (value) => typeof value === 'number' && apply(isSafe, undefined, [value]) && value >= 0
  && value <= 0xffffffff;

/** @typedef {WeakMap<object, unknown>} Memo the copies made in one call, by the object they copy */

/** A fresh memo for one call. @returns {Memo} */
export const memo = () => construct(SavedWeakMap, []);

/** What `make` gives for `key`, made once per memo. @template T @param {Memo} cache @param {object} key
 * @param {() => T} make @returns {T} */
export function once(cache, key, make) {
  if (!apply(memoHas, cache, [key])) apply(memoSet, cache, [key, make()]);
  return /** @type {T} */ (apply(memoGet, cache, [key]));
}

/** A deep copy of a value's own data, each object described once per memo however often it appears: a record as a
 * record with no prototype, a list as an array with the same length and holes. A function, a symbol and what a trap
 * makes unreadable are undefined, and so is an object past MAX_DEPTH or the call's MAX_STEPS.
 * @param {unknown} value @param {Memo} seen @param {number} [depth] @returns {unknown} */
export function snapshot(value, seen, depth = 0) {
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (apply(memoHas, seen, [value])) return apply(memoGet, seen, [value]);
  if (depth > MAX_DEPTH || !spend(seen, 1)) return undefined;
  const list = isList(value), copy = list ? [] : blank();
  apply(memoSet, seen, [value, copy]);
  apply(memoSet, seen, [copy, copy]);
  const data = ownEntries(value, list, seen);
  const length = /** @type {number} */ (list && data ? data.length : 0);
  if (!data || (list && !isLength(length))) {
    apply(memoSet, seen, [value, undefined]);
    return undefined;
  }
  const keys = apply(ownKeys, undefined, [data]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]), index = +key;
    if (list && !(index >= 0 && index < length && apply(isSafe, undefined, [index]) && `${index}` === key)) continue;
    put(copy, key, snapshot(data[key], seen, depth + 1));
  }
  if (list) apply(define, undefined, [copy, 'length', { __proto__: null, value: length }]);
  return copy;
}

/** A record's copy, made once per memo, or null when the value is no record (a list, a primitive) or a trap makes
 * it unreadable. @param {unknown} value @param {Memo} [seen] @returns {Record<string, unknown> | null} */
export function readRecord(value, seen = memo()) {
  if (value === null || typeof value !== 'object' || isList(value)) return null;
  return /** @type {Record<string, unknown> | null} */ (snapshot(value, seen) ?? null);
}

/** A list's own items below its own `length`, in index order, holes skipped. @param {unknown} value
 * @returns {unknown[]} */
function readList(value) {
  /** @type {unknown[]} */ const items = [];
  const data = isList(value) ? ownEntries(/** @type {object} */ (value), true) : null;
  const length = data ? data.length : -1;
  if (!isLength(length)) return items;
  /** @type {number[]} */ const at = [];
  const keys = apply(ownKeys, undefined, [data]);
  for (let i = 0; i < keys.length; i++) {
    const key = /** @type {string} */ (keys[i]), index = +key;
    if (index >= 0 && index < length && apply(isSafe, undefined, [index]) && `${index}` === key) {
      let j = at.length;
      for (; j > 0 && at[j - 1] > index; j--) put(at, j, at[j - 1]);
      put(at, j, index);
    }
  }
  for (let i = 0; i < at.length; i++) put(items, i, data[`${at[i]}`]);
  return items;
}

/** A record's own data, or an empty one. @param {unknown} value @param {Memo} [seen] */
export const recordOrBlank = (value, seen) => readRecord(value, seen) ?? blank();

/** The values `[value].flat()` gives: a list's own items below its own length, holes skipped; any other value
 * alone. An unreadable list gives none. @param {unknown} value @returns {unknown[]} */
export function flatOne(value) {
  if (!isList(value)) {
    /** @type {unknown[]} */ const one = [];
    put(one, 0, value);
    return one;
  }
  return readList(value);
}

/** A list's own records below its own length, each read once; a value that is no record is left out, and a value
 * that is no list has none. @param {unknown} value @param {Memo} [seen] @returns {Record<string, unknown>[]} */
export function readRecords(value, seen = memo()) {
  /** @type {Record<string, unknown>[]} */ const out = [];
  if (!isList(value)) return out;
  const items = readList(snapshot(value, seen));
  for (let i = 0; i < items.length; i++) {
    const data = readRecord(items[i], seen);
    if (data) append(out, data);
  }
  return out;
}

/** @param {string} text */
export const trim = (text) => apply(trimText, text, []);

/** A link as the browser reads it, so `https://example.com` matches `https://example.com/`. @param {string} href */
export function normal(href) {
  const trimmed = trim(href);
  if (!SavedURL) return trimmed;
  try { return apply(hrefOf, construct(SavedURL, [trimmed]), []); } catch { return trimmed; }
}

/** @param {string} href */
export function host(href) {
  if (!SavedURL) return href;
  try { return apply(hostOf, construct(SavedURL, [href]), []); } catch { return href; }
}

/** @template K, V @param {Map<K, V>} map @param {K} key @returns {V | undefined} */
export const lookup = (map, key) => apply(mapGet, map, [key]);

/** @param {Set<unknown> | undefined} set @param {unknown} value */
export const holds = (set, value) => set !== undefined && apply(setHas, set, [value]);

/** `nested`: in a list below the item at `index`. @typedef {{ index: number, value: string, nested?: true }} Hit */

/** The starters an item shows, its own words and those in the lists below it, all at the stored item's `index`.
 * @param {import('../model/list-items.js').ListItem} item @param {number} index @param {Set<string>} starters
 * @param {Hit[]} out @param {true} [nested] */
export function itemHits(item, index, starters, out, nested) {
  if (holds(starters, item.text)) append(out, { index, value: item.text, nested });
  for (let i = 0; i < item.lists.length; i++) {
    const { items } = item.lists[i];
    for (let j = 0; j < items.length; j++) itemHits(items[j], index, starters, out, true);
  }
}

/** A new Set filled with the saved `add`. @param {string[]} values @returns {Set<string>} */
export function setOf(values) {
  const set = /** @type {Set<string>} */ (construct(SavedSet, []));
  for (let i = 0; i < values.length; i++) apply(setAdd, set, [values[i]]);
  return set;
}

/** A primitive as String writes it; an object, which would run its own conversion, is ''. @param {unknown} value */
export const primitiveText = (value) =>
  (value !== null && (typeof value === 'object' || typeof value === 'function')) ? '' : toText(value);

/** A string, or '' for any other value. @param {unknown} value */
export const textOr = (value) => (typeof value === 'string' ? value : '');

/** The strings joined by `glue`, with no Array.prototype.join. @param {string[]} parts @param {string} glue */
export function joined(parts, glue) {
  let out = '';
  for (let i = 0; i < parts.length; i++) out += i ? glue + parts[i] : parts[i];
  return out;
}

/** Whether text ends on a closing quote after its own `.`, `!` or `?`, as `/[.!?]”$/` reads it. @param {string} text */
export function endsQuotedStop(text) {
  const at = text.length;
  if (at < 2 || apply(charCodeAt, text, [at - 1]) !== 0x201d) return false;
  const stop = apply(charCodeAt, text, [at - 2]);
  return stop === 0x2e || stop === 0x21 || stop === 0x3f;
}
