// The readers field-infer.js leans on, beside page code that may replace a String, RegExp, Set, Array or Error
// member, plant a getter or a prototype member, or hand over a proxy. Every member is taken once, here, and called
// through the saved Reflect.apply; loops are indexed, and nothing given is spread, destructured or iterated.
import { apply, codeAt, cut, matches, push, run } from './locale-tag.js';
import { isList, ownItems, ownLength } from './own-data.js';

const construct = Reflect.construct, defineProperty = Reflect.defineProperty, protoOf = Reflect.getPrototypeOf;
const SavedTypeError = TypeError, SavedSet = Set, setValues = Set.prototype.values;
const normalize = String.prototype.normalize, lower = String.prototype.toLowerCase;
const nextValue = /** @type {Iterator<unknown>} */ (protoOf(apply(setValues, construct(SavedSet, []), []))).next;
export const UNSAFE_SEGMENT = /^(?:__proto__|constructor|prototype)$/i;
const MARKS = /\p{Mark}/gu, WORD = /[a-z0-9]+/g, CAPS = /([A-Z])([A-Z][a-z])/g, CAMEL = /([a-z0-9])([A-Z])/g;

/** Defines `value` at `key` as plain data: no setter runs, and the descriptor has no prototype.
 * @param {object} target @param {string} key @param {unknown} value */
export function define(target, key, value) {
  const entry = { __proto__: null, value, enumerable: true, writable: true, configurable: true };
  apply(defineProperty, undefined, [target, key, /** @type {PropertyDescriptor} */ (entry)]);
}

/** @param {string} code @param {string} message @returns {never} */
export function refuse(code, message) {
  const error = construct(SavedTypeError, [message]);
  define(error, 'code', code);
  throw error;
}

/** Each match of the global `pattern` in `text` swapped, as `replace` gives, by the saved exec.
 * @param {string} text @param {RegExp} pattern @param {(found: RegExpExecArray) => string} swap */
export function swapAll(text, pattern, swap) {
  let out = '', from = 0;
  pattern.lastIndex = 0;
  for (let found = run(pattern, text); found !== null; found = run(pattern, text)) {
    out += cut(text, from, found.index) + swap(found);
    from = pattern.lastIndex;
  }
  return out + cut(text, from);
}

/** The occupied paths, read once: a list by its own data, dense below its own length; a Set by the saved
 * iterator. A hole, getter, lying length, other iterable or a trap refuses. @param {unknown} occupied */
export function occupiedPaths(occupied) {
  /** @type {unknown[]} */ const paths = [];
  const many = 'expected a collection of occupied field paths';
  if (isList(occupied)) {
    const length = ownLength(occupied), items = ownItems(occupied);
    if (length < 0 || items.length !== length) refuse('field-name', many);
    for (let i = 0; i < length; i++) {
      if (items[i][0] !== i) refuse('field-name', many);
      push(paths, items[i][1]);
    }
    return paths;
  }
  /** @type {Iterator<unknown>} */ let values;
  try {
    values = apply(setValues, occupied, []);
  } catch {
    refuse('field-name', many);
  }
  for (let step = apply(nextValue, values, []); step.done !== true; step = apply(nextValue, values, [])) {
    push(paths, step.value);
  }
  return paths;
}

export const nothing = () => '';
const spaced = (/** @type {RegExpExecArray} */ found) => `${found[1]} ${found[2]}`;

/** The first `end` items joined by `gap`. @param {string[]} list @param {string} gap @param {number} [end] */
export function joined(list, gap, end = list.length) {
  let out = '';
  for (let i = 0; i < end; i++) out += i ? gap + list[i] : list[i];
  return out;
}

/** The text cut at each full stop (code 46). @param {string} text */
export function dotted(text) {
  /** @type {string[]} */ const parts = [];
  for (let i = 0, start = 0; i <= text.length; i++) {
    if (i < text.length && codeAt(text, i) !== 46) continue;
    push(parts, cut(text, start, i));
    start = i + 1;
  }
  return parts;
}

/** Whether any part, or any dotted piece of one, is a reserved name. @param {string[]} parts */
export function unsafe(parts) {
  for (let i = 0; i < parts.length; i++) {
    const pieces = dotted(parts[i]);
    for (let j = 0; j < pieces.length; j++) if (matches(UNSAFE_SEGMENT, pieces[j])) return true;
  }
  return false;
}

/** A label's lowercase ASCII words: marks dropped, camelCase and acronyms split. @param {string} label */
export function words(label) {
  const bare = swapAll(apply(normalize, label, ['NFKD']), MARKS, nothing);
  const text = apply(lower, swapAll(swapAll(bare, CAPS, spaced), CAMEL, spaced), []);
  /** @type {string[]} */ const list = [];
  WORD.lastIndex = 0;
  for (let found = run(WORD, text); found !== null; found = run(WORD, text)) push(list, found[0]);
  return list;
}
