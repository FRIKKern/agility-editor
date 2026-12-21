// The lists renderRow builds from a node's copies, as the live calls it replaces build them, on built-ins taken at
// load: bound fields as `map` gives them, references as a spread and a Set give them.

const apply = Reflect.apply, define = Reflect.defineProperty, isArray = Array.isArray, SavedTypeError = TypeError;
/** @param {unknown} v @returns {v is unknown[]} */
const isList = (v) => v !== null && typeof v === 'object' && apply(isArray, undefined, [v]);
/** @template T @param {T[]} list @param {T} value */
function append(list, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ (entry)]);
}

/** Each bound field's `field`, as `boundFields.map(({ field }) => field)` gives them. @param {unknown} list */
export function fieldsOf(list) {
  if (list == null) return undefined;
  if (!isList(list)) throw new SavedTypeError('boundFields is not a list');
  /** @type {{ name: string, title?: string }[]} */ const out = [];
  for (let i = 0; i < list.length; i++) append(out, /** @type {{ field: { name: string } }} */ (list[i]).field);
  return out;
}
/** The values a spread gives: a list's items, a string's code points, else a TypeError. @param {unknown} value */
export function spreadOf(value) {
  if (isList(value)) return value;
  if (typeof value !== 'string') throw new SavedTypeError('boundFieldRefs is not iterable');
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < value.length; i++) {
    const pair = isPair(value, i);
    append(out, `${value[i]}${pair ? value[i + 1] : ''}`);
    if (pair) i++;
  }
  return out;
}
/** @param {string} text @param {number} i */
const isPair = (text, i) => i + 1 < text.length && text[i] >= '\ud800' && text[i] <= '\udbff'
  && text[i + 1] >= '\udc00' && text[i + 1] <= '\udfff';
/** Adds `value` once, as a Set compares. @param {unknown[]} list @param {unknown} value */
export function once(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value || (list[i] !== list[i] && value !== value)) return;
  append(list, value);
}
