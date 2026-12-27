// The String, RegExp, Map and Set members mail-markup.js calls, taken here at load and called through the saved
// Reflect.apply, so page code that later replaces one changes no check. A pattern is run by the saved exec, which
// reads no `exec` member of the pattern; a list grows by definition, so an Array.prototype setter never runs; a
// lookup goes through the saved Map and Set members, never through an iterator or a `size` the page can replace.

const SavedReflect = Reflect, SavedMap = Map, SavedSet = Set, SavedTypeError = TypeError;
export const apply = SavedReflect.apply;
const construct = SavedReflect.construct, define = SavedReflect.defineProperty;
const describe = SavedReflect.getOwnPropertyDescriptor;
const exec = RegExp.prototype.exec, startsWith = String.prototype.startsWith, endsWith = String.prototype.endsWith;
const slice = String.prototype.slice, indexOf = String.prototype.indexOf, charCodeAt = String.prototype.charCodeAt;
const toWellFormed = String.prototype.toWellFormed;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set, mapHas = SavedMap.prototype.has;
const setHas = SavedSet.prototype.has, setAdd = SavedSet.prototype.add;
const setSize = /** @type {() => number} */ (apply(describe, undefined, [SavedSet.prototype, 'size'])?.get);

/** The match of `pattern` in `text` by the saved exec, from `at` when given. @param {RegExp} pattern
 * @param {string} text @param {number} [at] @returns {RegExpExecArray | null} */
export function run(pattern, text, at) {
  if (at !== undefined) pattern.lastIndex = at;
  return apply(exec, pattern, [text]);
}
/** Whether `pattern` matches `text`. @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => run(pattern, text) !== null;
/** @param {string} text @param {string} part @param {number} [at] @returns {boolean} */
export const starts = (text, part, at = 0) => apply(startsWith, text, [part, at]);
/** @param {string} text @param {string} part @returns {boolean} */
export const ends = (text, part) => apply(endsWith, text, [part]);
/** @param {string} text @param {number} start @param {number} [end] @returns {string} */
export const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);
/** @param {string} text @param {string} part @returns {number} */
export const find = (text, part) => apply(indexOf, text, [part]);
/** @param {string} text @param {number} at @returns {number} */
export const codeAt = (text, at) => apply(charCodeAt, text, [at]);
/** The text with each lone surrogate as U+FFFD. @param {string} text @returns {string} */
export const wellFormed = (text) => apply(toWellFormed, text, []);

/** Appends `value` as an own data item. @template T @param {T[]} list @param {T} value */
export function put(list, value) {
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ ({ __proto__: null, value,
    enumerable: true, writable: true, configurable: true })]);
}

/** A fresh Map, by the constructor taken at load. @template K, V @returns {Map<K, V>} */
export const newMap = () => /** @type {Map<K, V>} */ (construct(SavedMap, []));
/** A fresh Set, by the constructor taken at load. @template T @returns {Set<T>} */
export const newSet = () => /** @type {Set<T>} */ (construct(SavedSet, []));
/** @template K, V @param {Map<K, V>} map @param {K} key @returns {V | undefined} */
export const mapAt = (map, key) => apply(mapGet, map, [key]);
/** @template K, V @param {Map<K, V>} map @param {K} key @param {V} value */
export const mapPut = (map, key, value) => void apply(mapSet, map, [key, value]);
/** @template K @param {Map<K, unknown>} map @param {K} key @returns {boolean} */
export const mapHolds = (map, key) => apply(mapHas, map, [key]);
/** @template T @param {Set<T>} set @param {T} value @returns {boolean} */
export const holds = (set, value) => apply(setHas, set, [value]);
/** @template T @param {Set<T>} set @param {T} value */
export const add = (set, value) => void apply(setAdd, set, [value]);
/** @param {Set<unknown>} set @returns {number} */
export const sizeOf = (set) => apply(setSize, set, []);

const ENTITY = /** @type {Record<number, string>} */ ({ __proto__: null, 60: '&lt;', 62: '&gt;', 38: '&amp;',
  34: '&quot;', 39: '&#39;', 13: '&#13;' });

/** Well formed, with markup and CR escaped and optional LF breaks. @param {string} value */
export function escape(value, breaks = false) {
  // A string only: no other value is coerced, so no toString or Symbol.toPrimitive of it runs.
  if (typeof value !== 'string') throw apply(SavedTypeError, undefined, ['escape reads only a string']);
  const text = wellFormed(value);
  let out = '', from = 0;
  for (let i = 0; i < text.length; i++) {
    const code = codeAt(text, i), entity = breaks && code === 10 ? '<br>' : ENTITY[code];
    if (entity === undefined) continue;
    out += cut(text, from, i) + entity;
    from = i + 1;
  }
  return out + cut(text, from);
}
