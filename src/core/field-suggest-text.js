// The string, Set and Map work field-suggest.js does, through built-ins taken at load: a regular expression runs only
// through the saved exec, and no String, Array, Set or Map member a page could swap is looked up live.
import { push } from './field-suggest-read.js';

const SavedReflect = Reflect, SavedArray = Array, SavedString = String, SavedRegExp = RegExp, SavedSet = Set;
const SavedMap = Map, clone = structuredClone, apply = SavedReflect.apply, construct = SavedReflect.construct;
const sort = SavedArray.prototype.sort, exec = SavedRegExp.prototype.exec, normalize = SavedString.prototype.normalize;
const lower = SavedString.prototype.toLowerCase, trim = SavedString.prototype.trim;
const slice = SavedString.prototype.slice, lastIndexOf = SavedString.prototype.lastIndexOf;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set;

/** Each match of a global `pattern` in `text` replaced by `swap(match)`, by the saved exec.
 * @param {RegExp} pattern @param {string} text @param {(match: RegExpExecArray) => string} swap */
function replaced(pattern, text, swap) {
  let out = '', from = 0;
  pattern.lastIndex = 0;
  for (let match = apply(exec, pattern, [text]); match !== null; match = apply(exec, pattern, [text])) {
    out += apply(slice, text, [from, match.index]) + swap(match);
    from = match.index + match[0].length;
    if (match[0].length === 0) pattern.lastIndex++;
  }
  return out + apply(slice, text, [from]);
}

const MARK = /\p{M}/gu, SLUG_CAMEL = /([a-z0-9])([A-Z])/g, SLUG_GAP = /[^a-z0-9]+/g, SLUG_EDGE = /^_+|_+$/g;
const WORD_CAMEL = /([\p{Ll}\p{N}])(\p{Lu})/gu, WORD = /[\p{L}\p{N}]+/gu;

/** @param {string} text */
const bare = (text) => replaced(MARK, apply(normalize, text, ['NFKD']), () => '');

/** A field key spelled from `value`: no marks, snake case, only a-z, 0-9 and inner `_`. @param {string} value */
export function slug(value) {
  const snake = apply(lower, replaced(SLUG_CAMEL, bare(value), (m) => `${m[1]}_${m[2]}`), []);
  return replaced(SLUG_EDGE, replaced(SLUG_GAP, snake, () => '_'), () => '');
}

/** The lower-case words in a string; none for anything else. @param {unknown} value @returns {string[]} */
export function words(value) {
  /** @type {string[]} */ const out = [];
  if (typeof value !== 'string') return out;
  const text = apply(lower, replaced(WORD_CAMEL, bare(value), (m) => `${m[1]} ${m[2]}`), []);
  WORD.lastIndex = 0;
  for (let match = apply(exec, WORD, [text]); match !== null; match = apply(exec, WORD, [text])) push(out, match[0]);
  return out;
}

/** Whether `pattern` (not global) matches `text`. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;
/** @param {string} text */
export const trimmed = (text) => apply(trim, text, []);
/** The text after the last `.`, or all of it. @param {unknown} text */
export const lastSegment = (text) => typeof text === 'string'
  ? apply(slice, text, [apply(lastIndexOf, text, ['.']) + 1]) : undefined;
/** @param {string[]} parts @param {string} between */
export function joined(parts, between) {
  let out = '';
  for (let i = 0; i < parts.length; i++) out += i ? between + parts[i] : parts[i];
  return out;
}
/** @template T @param {T[]} items @param {(a: T, b: T) => number} order */
export const sorted = (items, order) => apply(sort, items, [order]);
/** A detached plain copy of data this module made, by the saved structuredClone. @template T @param {T} value */
export const detached = (value) => clone(value);
/** @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @template K, V @returns {Map<K, V>} */
export const newMap = () => /** @type {Map<K, V>} */ (construct(SavedMap, []));
/** @param {Set<unknown>} set @param {unknown} value */
export const has = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const add = (set, value) => { apply(setAdd, set, [value]); };
/** @template K, V @param {Map<K, V>} map @param {K} key @returns {V | undefined} */
export const lookup = (map, key) => apply(mapGet, map, [key]);
/** @template K, V @param {Map<K, V>} map @param {K} key @param {V} value */
export const store = (map, key, value) => { apply(mapSet, map, [key, value]); };
