// The built-ins import-fe.js and its helpers use on data that is already their own, each taken here at load and called
// through the saved Reflect.apply, so a page that replaces a Reflect, Object, Array, String, RegExp, WeakMap or Error
// member, or plants a prototype getter or setter, changes no copy, no match, no order and no refusal.
import { OpRefused } from './place.js';

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedWeakMap = WeakMap, SavedError = Error;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty, ownKeys = SavedReflect.ownKeys;
const setProto = SavedReflect.setPrototypeOf, create = SavedObject.create, hasOwn = SavedObject.hasOwn;
const isArray = SavedArray.isArray, REFUSAL = OpRefused.prototype;
const weakGet = SavedWeakMap.prototype.get, weakSet = SavedWeakMap.prototype.set;
const exec = RegExp.prototype.exec, trim = String.prototype.trim, slice = String.prototype.slice;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** @param {string} text @param {number} start @param {number} [end] */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** Whether `value` is one of our own lists. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** Whether `value` is one of our own records: an object that is no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);
/** The own data at `key` of one of our own objects, never an inherited one. @param {object} value @param {string} key
 * @returns {unknown} */
export const own = (value, key) => apply(hasOwn, undefined, [value, key]) ? value[key] : undefined;
/** A record with no prototype. @returns {Record<string, unknown>} */
export const record = () => create(null);
/** Whether one of our own objects has `key` as its own. @param {object} value @param {string} key */
export const owns = (value, key) => apply(hasOwn, undefined, [value, key]);
/** The own keys of one of our own objects. @param {object} value @returns {PropertyKey[]} */
export const keysOf = (value) => apply(ownKeys, undefined, [value]);

/** The findings each refusal made here carries, kept apart from the error a caller could tamper with. */
const refusals = construct(SavedWeakMap, []);
/** An OpRefused built with no constructor run past Error's own: every field is defined, so no setter fires.
 * @param {string} code @param {string} message @param {unknown[]} findings @returns {OpRefused} */
export function refusal(code, message, findings) {
  const error = construct(SavedError, [message]);
  apply(setProto, undefined, [error, REFUSAL]);
  put(error, 'name', 'OpRefused');
  put(error, 'code', code);
  put(error, 'findings', findings);
  apply(weakSet, refusals, [error, findings]);
  return /** @type {OpRefused} */ (/** @type {unknown} */ (error));
}
/** The findings of a refusal made here, else undefined; nothing of `error` itself is read. @param {unknown} error */
export const refusalFindings = (error) => error !== null && typeof error === 'object'
  ? apply(weakGet, refusals, [error]) : undefined;
/** The import's refusal at `path`. @param {string} path @param {string} message */
export const refuse = (path, message) => refusal('fluid-import', `${path}: ${message}`,
  [{ code: 'fluid-import', path, message }]);

/** `list` sorted stably by `compare`, as Array.prototype.sort sorts, each comparison charged. @template T
 * @param {T[]} list @param {(a: T, b: T) => number} compare @param {(count: number) => void} charge @returns {T[]} */
export function sortedBy(list, compare, charge) {
  const n = list.length;
  /** @type {T[]} */ let from = [];
  for (let i = 0; i < n; i++) put(from, i, list[i]);
  for (let w = 1; w < n; w *= 2) {
    /** @type {T[]} */ const to = [];
    for (let s = 0; s < n; s += 2 * w) {
      const mid = s + w < n ? s + w : n, end = s + 2 * w < n ? s + 2 * w : n;
      for (let i = s, j = mid, k = s; k < end; k++) {
        if (i < mid && j < end) charge(1);
        put(to, k, i < mid && (j >= end || compare(from[i], from[j]) <= 0) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  return from;
}
