// Plain-data helpers for taste-translate.js, beside page code that may replace a Reflect, Object, Array, Number, String
// or RegExp member: each is taken here, at load, and called through the saved Reflect.apply. Patterns run only through
// the saved RegExp.prototype.exec, never `test`, `replace` or a Symbol method a page could plant. Records made here
// have no prototype, lists are arrays written by index, and a table keeps its string keys in insertion order. Nothing
// here reads a caller's object: only snapshots the reader made (taste-translate-read.js) and values made from them.
const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedNumber = Number;
const SavedString = String, SavedRegExp = RegExp;
export const apply = SavedReflect.apply;
const define = SavedReflect.defineProperty, create = SavedObject.create, hasOwnOf = SavedObject.hasOwn;
const keysOf = SavedObject.keys, isArrayOf = SavedArray.isArray, sortOf = SavedArray.prototype.sort;
const isFiniteOf = SavedNumber.isFinite, isIntegerOf = SavedNumber.isInteger;
const exec = SavedRegExp.prototype.exec, slice = SavedString.prototype.slice;
const find = SavedString.prototype.indexOf, trim = SavedString.prototype.trim;
const HIDDEN = /[​﻿]+/gu, SPACE = /\s+/gu;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value @param {boolean} [enumerable] */
export function put(target, key, value, enumerable = true) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable, configurable: true }]);
}

/** @param {unknown[]} list @param {unknown} value */
export const push = (list, value) => put(list, list.length, value);
/** @param {object} value @param {PropertyKey} key */
export const has = (value, key) => apply(hasOwnOf, undefined, [value, key]);
/** @param {unknown} value @returns {boolean} */
export const isList = (value) => apply(isArrayOf, undefined, [value]);
/** @param {unknown} value */
export const isFinite = (value) => apply(isFiniteOf, undefined, [value]);
/** @param {unknown} value */
export const isInteger = (value) => apply(isIntegerOf, undefined, [value]);
/** A snapshot's own enumerable string keys. @param {object} value @returns {string[]} */
export const names = (value) => apply(keysOf, undefined, [value]);
/** A snapshot record: an object that is no list. @param {unknown} value @returns {boolean} */
export const isRec = (value) => value !== null && typeof value === 'object' && !isList(value);
/** A snapshot record's own value at `key`, or undefined for anything else: no list or prototype member is read.
 * @param {unknown} value @param {string} key */
export const prop = (value, key) => isRec(value) && has(value, key) ? value[key] : undefined;
/** @template T @param {T[]} list @param {(a: T, b: T) => number} order @returns {T[]} */
export const sort = (list, order) => apply(sortOf, list, [order]);
/** Whether `pattern` matches anywhere in `text`. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text @param {string} part */
export const at = (text, part) => apply(find, text, [part]);
/** @param {string} text @param {number} start @param {number} [end] @returns {string} */
export const cut = (text, start, end) => apply(slice, text, [start, end]);

/** `text` with each match of the global `pattern` replaced by `by`. @param {RegExp} pattern @param {string} text
 * @param {string} by */
function swap(pattern, text, by) {
  let out = '', last = 0;
  pattern.lastIndex = 0;
  for (let found = apply(exec, pattern, [text]); found !== null; found = apply(exec, pattern, [text])) {
    out += cut(text, last, found.index) + by;
    last = found.index + found[0].length;
  }
  return out + cut(text, last);
}

/** Visible copy: zero-width marks dropped, runs of space joined, the ends trimmed; '' for anything not a string.
 * @param {unknown} value @returns {string} */
export const text = (value) => typeof value === 'string' ? apply(trim, swap(SPACE, swap(HIDDEN, value, ''), ' '), [])
  : '';

/** @typedef {{ __proto__?: null, keys: string[], values: object }} Table */
/** A string-keyed table in insertion order. @returns {Table} */
export const table = () => ({ __proto__: null, keys: [], values: apply(create, undefined, [null]) });
/** @param {Table} map @param {unknown} key @returns {boolean} */
export const tHas = (map, key) => typeof key === 'string' && has(map.values, key);
/** @param {Table} map @param {unknown} key */
export const tGet = (map, key) => tHas(map, key) ? map.values[/** @type {string} */ (key)] : undefined;
/** @param {Table} map @param {string} key @param {unknown} value */
export function tSet(map, key, value) {
  if (!tHas(map, key)) push(map.keys, key);
  put(map.values, key, value);
}
