// The built-ins copy-stress.js and its helpers use on data that is already their own, each taken here at load and
// called through the saved Reflect.apply, so a page that later replaces a Reflect, Object, Array, String, Math, Map,
// RegExp or Intl member, or plants a prototype getter or setter, changes no copy, no stressed word and no budget.

const SavedReflect = Reflect, SavedObject = Object, SavedArray = Array, SavedString = String, SavedMath = Math;
const SavedSegmenter = Intl.Segmenter;
export const apply = SavedReflect.apply, construct = SavedReflect.construct;
const define = SavedReflect.defineProperty, ownKeys = SavedReflect.ownKeys, protoOf = SavedReflect.getPrototypeOf;
const hasOwn = SavedObject.hasOwn, create = SavedObject.create, isArray = SavedArray.isArray;
const exec = RegExp.prototype.exec, mapGet = Map.prototype.get;
export const ceil = SavedMath.ceil, max = SavedMath.max, min = SavedMath.min;
export const MAX_SAFE = Number.MAX_SAFE_INTEGER;

const GRAPHEMES = construct(SavedSegmenter, ['und', { __proto__: null, granularity: 'grapheme' }]);
const SEGMENT = SavedSegmenter.prototype.segment;
const SAMPLE = apply(SEGMENT, GRAPHEMES, ['']);
const SEGMENTS = protoOf(SAMPLE)[Symbol.iterator];
const NEXT = /** @type {{ next: () => unknown }} */ (protoOf(apply(SEGMENTS, SAMPLE, []))).next;

/** Defines `value` at `key` as plain data: no prototype setter runs. @param {object} target @param {PropertyKey} key
 * @param {unknown} value */
export function put(target, key, value) {
  apply(define, undefined, [target, key, { __proto__: null, value, writable: true, enumerable: true,
    configurable: true }]);
}
/** Sets one of our own lists' length, keeping trailing holes. @param {unknown[]} list @param {number} length */
export const setLength = (list, length) =>
  apply(define, undefined, [list, 'length', { __proto__: null, value: length }]);
/** @param {unknown[]} list @param {unknown} value */
export const append = (list, value) => put(list, list.length, value);
/** A fresh list. @template T @returns {T[]} */
export const list = () => /** @type {T[]} */ (/** @type {unknown} */ (construct(SavedArray, [])));
/** A record with no prototype, for this module's own bookkeeping. @returns {Record<string, unknown>} */
export const bare = () => create(null);
/** Whether `value` is one of our own lists. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);
/** Whether `value` is one of our own records: an object that is no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
export const isRecord = (value) => value !== null && typeof value === 'object' && !isList(value);
/** Whether one of our own objects has `key` as its own. @param {unknown} value @param {PropertyKey} key */
export const owns = (value, key) => value !== null && (typeof value === 'object' || typeof value === 'function')
  && apply(hasOwn, undefined, [value, key]);
/** The own data at `key` of one of our own values, never an inherited one. @param {unknown} value
 * @param {PropertyKey} key @returns {unknown} */
export const own = (value, key) => owns(value, key) ? /** @type {Record<PropertyKey, unknown>} */ (value)[key]
  : undefined;
/** An own number, as the shapes copy stress reads promise one. @param {unknown} value @param {PropertyKey} key */
export const num = (value, key) => /** @type {number} */ (own(value, key));
/** The own string keys of one of our own records, in their own order. @param {object} value @returns {string[]} */
export const keysOf = (value) => /** @type {string[]} */ (apply(ownKeys, undefined, [value]));
/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @template K, V @param {Map<K, V>} map @param {K} key @returns {V | undefined} */
export const lookup = (map, key) => apply(mapGet, map, [key]);
/** A primitive as String() writes it. @param {string | number | boolean} value */
export const text = (value) => SavedString(value);
/** A set of names, as a record with no prototype. @param {string} names */
export function names(names) {
  const set = bare();
  let word = '';
  for (let i = 0; i <= names.length; i++) {
    if (i < names.length && names[i] !== ' ') word += names[i];
    else if (word) {
      set[word] = true;
      word = '';
    }
  }
  return set;
}
/** Whether `value` is a name in `set`; a value that is not a string names nothing.
 * @param {Record<string, unknown>} set @param {unknown} value */
export const named = (set, value) => typeof value === 'string' && owns(set, value);
/** The indices one of our own lists holds, ascending; a hole holds none, so a sparse list costs only what it holds.
 * @param {unknown[]} value */
export function indices(value) {
  const keys = keysOf(value), out = list();
  for (let i = 0; i < keys.length; i++) if (keys[i] !== 'length') append(out, +keys[i]);
  return out;
}
/** @param {unknown[]} parts @param {string} separator */
export function join(parts, separator) {
  let out = '';
  for (let i = 0; i < parts.length; i++) out += (i ? separator : '') + parts[i];
  return out;
}
/** The grapheme clusters of `value`, by the segmenter and iterator taken at load. @param {string} value */
export function graphemes(value) {
  const out = list();
  const steps = apply(SEGMENTS, apply(SEGMENT, GRAPHEMES, [value]), []);
  for (;;) {
    const step = apply(NEXT, steps, []);
    if (own(step, 'done') === true) return out;
    append(out, own(own(step, 'value'), 'segment'));
  }
}
