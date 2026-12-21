// The JSON copy field-graph-build.js makes of each block, with the same contract and messages as copyData
// (model/intent.js): finite numbers, strings, booleans and null as they are; records with string keys only, sorted
// by code unit; dense lists; enumerable data properties only. It runs on the reader's own copies, so no caller trap
// or accessor is reached, and it charges the call's budget for every key it lists and every comparison its stable
// merge sort makes. A failure is OpRefused('graph-data') naming the path, as before.
import { OpRefused } from './place.js';
import { charge } from './field-graph-read.js';

const apply = Reflect.apply, ownKeys = Reflect.ownKeys, describe = Reflect.getOwnPropertyDescriptor;
const define = Reflect.defineProperty, hasOwn = Object.hasOwn, isArray = Array.isArray;
const isFinite = Number.isFinite, isSafeInteger = Number.isSafeInteger, SavedString = String;

/** @typedef {import('./field-graph-read.js').Reads} Reads */

/** @param {object} target @param {PropertyKey} key @param {unknown} value */
function put(target, key, value) {
  apply(define, undefined, [target, key, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new OpRefused('graph-data', `${path}: ${message}`);
}

/** The keys as strings, sorted by code unit in a stable merge; each comparison is charged.
 * @param {Reads} reads @param {(string | symbol)[]} list @param {string} path */
function sorted(reads, list, path) {
  const n = list.length;
  /** @type {string[]} */ let from = [];
  for (let i = 0; i < n; i++) put(from, i, apply(SavedString, undefined, [list[i]]));
  for (let w = 1; w < n; w *= 2) {
    /** @type {string[]} */ const to = [];
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end; k++) {
        let left = i < mid;
        if (left && j < end) {
          charge(reads, path);
          left = from[i] <= from[j];
        }
        put(to, k, left ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}

/** @param {Reads} reads @param {unknown} value @param {string} path @returns {unknown} */
export function jsonOf(reads, value, path) {
  charge(reads, path);
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && apply(isFinite, undefined, [value])) return value === 0 ? 0 : value;
  if (value === undefined || typeof value !== 'object') invalid(path, 'expected acyclic JSON data');
  const list = apply(isArray, undefined, [value]), keys = apply(ownKeys, undefined, [value]);
  for (let i = 0; i < keys.length; i++) {
    charge(reads, path);
    if (typeof keys[i] !== 'string') invalid(path, 'expected string keys');
  }
  const length = list ? /** @type {unknown[]} */ (value).length : 0;
  if (list && (!apply(isSafeInteger, undefined, [length]) || keys.length !== length + 1)) {
    invalid(path, 'expected a dense list');
  }
  const names = list ? null : sorted(reads, keys, path);
  /** @type {object} */ const copy = list ? [] : {};
  for (let i = 0; i < (names ? names.length : length); i++) {
    const key = names ? names[i] : `${i}`;
    const entry = apply(describe, undefined, [value, key]);
    if (entry === undefined || entry.enumerable !== true || !apply(hasOwn, undefined, [entry, 'value'])) {
      invalid(path, 'expected enumerable data properties');
    }
    put(copy, key, jsonOf(reads, entry.value, `${path}.${key}`));
  }
  return copy;
}
