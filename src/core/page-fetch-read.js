// The reads page-fetch.js makes of what it is handed: settings, an env, query params, a list. It runs beside page code
// that may replace a built-in or plant a prototype member, so every built-in it calls is taken here, at load, and
// called through the saved Reflect.apply or Reflect.construct. Each object is read once per call, by its own keys and
// property descriptors, so no getter runs, no prototype is reached, and what a trap throws reads as none.

export const apply = Reflect.apply, construct = Reflect.construct;
const defineProperty = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor;
const ownKeys = Reflect.ownKeys, hasOwn = Object.hasOwn, isArray = Array.isArray;
const floor = Math.floor, isFinite = Number.isFinite, SavedTypeError = TypeError, SavedRangeError = RangeError;
const trimText = String.prototype.trim, charCodeAt = String.prototype.charCodeAt, slice = String.prototype.slice;
const encodeComponent = encodeURIComponent, HEX = '0123456789ABCDEF', stringify = JSON.stringify;
export const exec = RegExp.prototype.exec;

/** `text` as application/x-www-form-urlencoded writes it, as URLSearchParams does, without it: Node's own
 * URLSearchParams appends to an array that an Array.prototype index setter sees. ASCII letters, digits and `*-._`
 * stay, a space is `+`, a lone surrogate is U+FFFD, and every other byte of the UTF-8 is `%XX`. @param {string} text */
export function formEncode(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = apply(charCodeAt, text, [i]), next = i + 1 < text.length ? apply(charCodeAt, text, [i + 1]) : 0;
    if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 42 || c === 45 || c === 46
      || c === 95) out += apply(slice, text, [i, i + 1]);
    else if (c === 32) out += '+';
    else if (c < 128) out += `%${HEX[c >> 4]}${HEX[c & 15]}`;
    else if (c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      out += encodeComponent(apply(slice, text, [i, i + 2]));
      i++;
    } else if (c >= 0xd800 && c <= 0xdfff) out += '%EF%BF%BD';
    else out += encodeComponent(apply(slice, text, [i, i + 1]));
  }
  return out;
}

/** `&$<name>=<JSON>` for each pair, form-encoded. As URLSearchParams.set does, names alike once written (a lone
 * surrogate is U+FFFD) keep the first one's place and the last one's value.
 * @param {[string, string | number | boolean | null][]} pairs */
export function paramsSearch(pairs) {
  const at = /** @type {Record<string, number>} */ (/** @type {unknown} */ ({ __proto__: null }));
  /** @type {string[]} */ const names = [], values = [];
  for (let i = 0; i < pairs.length; i++) {
    const name = formEncode(`$${pairs[i][0]}`);
    if (at[name] === undefined) {
      put(at, name, names.length);
      put(names, names.length, name);
    }
    put(values, at[name], formEncode(stringify(pairs[i][1])));
  }
  let out = '';
  for (let i = 0; i < names.length; i++) out += `&${names[i]}=${values[i]}`;
  return out;
}

/** Defines `value` at `key` as plain data, so no prototype setter runs. @param {object} target
 * @param {string | number} key @param {unknown} value */
export function put(target, key, value) {
  apply(defineProperty, undefined, [target, key, { __proto__: null, value, enumerable: true, writable: true,
    configurable: true }]);
}

/** @typedef {{ data: boolean, enumerable: boolean, value: unknown }} Slot */
/** @typedef {{ keys: string[], slots: Record<string, Slot> } | null} Snapshot */
/** @typedef {WeakMap<object, Snapshot>} Memo */
const SavedWeakMap = WeakMap, memoGet = WeakMap.prototype.get, memoSet = WeakMap.prototype.set;
const memoHas = WeakMap.prototype.has;

/** A fresh memo for one call: each object is read once in it, however often it is handed, so an aliased proxy
 * passed as two arguments runs its traps once. @returns {Memo} */
export const newMemo = () => construct(SavedWeakMap, []);

/** `value`'s own string keys and their descriptors, each read once into records with no prototype and kept in
 * `memo`; null for a value that is not an object, or one a trap makes unreadable (a revoked proxy).
 * @param {unknown} value @param {Memo} memo @returns {Snapshot} */
function snapshot(value, memo) {
  if (value === null || typeof value !== 'object') return null;
  if (apply(memoHas, memo, [value])) return apply(memoGet, memo, [value]);
  apply(memoSet, memo, [value, null]);
  /** @type {Snapshot} */ let read = null;
  try {
    const keys = apply(ownKeys, undefined, [value]);
    /** @type {string[]} */ const names = [];
    const slots = /** @type {Record<string, Slot>} */ (/** @type {unknown} */ ({ __proto__: null }));
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string') continue;
      const entry = apply(describe, undefined, [value, key]);
      if (entry === undefined) continue;
      const data = apply(hasOwn, undefined, [entry, 'value']);
      put(slots, key, { __proto__: null, data, enumerable: entry.enumerable === true, value: data ? entry.value : 0 });
      put(names, names.length, key);
    }
    read = { keys: names, slots };
  } catch { read = null; }
  apply(memoSet, memo, [value, read]);
  return read;
}

/** `value`'s own data property `key` as `{ value }` (a record with no prototype), or null when it has none. The
 * value is read once per `memo` (see snapshot), so no getter runs, and a proxy whose trap throws reads as none.
 * @param {unknown} value @param {string} key @param {Memo} [memo] @returns {{ value: unknown } | null} */
export function ownEntry(value, key, memo = newMemo()) {
  const read = snapshot(value, memo), slot = read === null ? undefined : read.slots[key];
  if (slot === undefined || !slot.data) return null;
  return /** @type {{ value: unknown }} */ (/** @type {unknown} */ ({ __proto__: null, value: slot.value }));
}

/** `value`'s own data property `key` when it is a string, else ''. @param {unknown} value @param {string} key
 * @param {Memo} [memo] */
export function ownText(value, key, memo = newMemo()) {
  const entry = ownEntry(value, key, memo);
  return entry !== null && typeof entry.value === 'string' ? entry.value : '';
}

/** `text` without spaces or line ends at either end, by the saved trim. @param {string} text */
export const trim = (text) => apply(trimText, text, []);

/** `text` without the `/` (code 47) it ends with, however many. @param {string} text */
export function noTrailingSlash(text) {
  let end = text.length;
  while (end > 0 && apply(charCodeAt, text, [end - 1]) === 47) end--;
  return apply(slice, text, [0, end]);
}

/** `text` cut at each `,` (code 44), each part trimmed, blanks and repeats dropped, first spelling first.
 * @param {string} text @returns {string[]} */
export function commaList(text) {
  /** @type {string[]} */ const out = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && apply(charCodeAt, text, [i]) !== 44) continue;
    const part = trim(apply(slice, text, [start, i]));
    start = i + 1;
    let seen = !part;
    for (let k = 0; k < out.length && !seen; k++) seen = out[k] === part;
    if (!seen) put(out, out.length, part);
  }
  return out;
}

/** Whether `list` is an array, a revoked proxy being none. @param {unknown} list */
function isList(list) {
  try { return apply(isArray, undefined, [list]); } catch { return false; }
}

/** The first `count` items of `value`'s own data property `key` when that is an array, each its own data item read
 * once, else undefined. A count that is no number is none; one past 2^32 - 1 is a RangeError, as Array.from's is.
 * @param {unknown} value @param {string} key @param {number} count @returns {unknown[]} */
export function ownItems(value, key, count) {
  const memo = newMemo();
  const length = typeof count === 'number' && count > 0 ? (isFinite(count) ? floor(count) : Infinity) : 0;
  if (length > 0xffffffff) throw construct(SavedRangeError, ['Invalid array length']);
  const entry = ownEntry(value, key, memo), list = entry === null ? undefined : entry.value, array = isList(list);
  /** @type {unknown[]} */ const out = [];
  for (let at = 0; at < length; at++) {
    const item = array ? ownEntry(list, `${at}`, memo) : null;
    put(out, at, item === null ? undefined : item.value);
  }
  return out;
}

/** Query params as `[name, value]` pairs: each own enumerable string-keyed data property, read once, in key order,
 * as Object.entries orders them. A value must be a string, a finite number, a boolean or null, which JSON writes
 * without reading anything; params that cannot be read, or any other value, throw a fresh TypeError of ours.
 * @param {unknown} params @param {Memo} [memo] @returns {[string, string | number | boolean | null][]} */
export function ownParams(params, memo = newMemo()) {
  const refused = () => construct(SavedTypeError, ['query params are a record of strings, numbers, booleans or null']);
  const read = snapshot(params, memo);
  if (read === null) throw refused();
  /** @type {[string, string | number | boolean | null][]} */ const out = [];
  for (let i = 0; i < read.keys.length; i++) {
    const key = read.keys[i], slot = read.slots[key];
    if (!slot.enumerable) continue;
    if (!slot.data) throw refused();
    const value = slot.value;
    if (!(typeof value === 'string' || typeof value === 'boolean' || value === null
      || (typeof value === 'number' && isFinite(value)))) throw refused();
    put(out, out.length, [key, value]);
  }
  return out;
}
