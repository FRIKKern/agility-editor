// The small readers and writers the plain-words files share: own data only, one item at a time, with every built-in
// taken at load, so a page that replaces one later changes no words.
import { isList, ownData, ownLength } from './own-data.js';

/** @typedef {Record<string, any>} Data */
/** A list of names as a table with no prototype. @typedef {Readonly<Record<string, true>>} Names */

const call = Reflect.apply, define = Reflect.defineProperty, exec = RegExp.prototype.exec;
const describe = Reflect.getOwnPropertyDescriptor, hasOwn = Object.hasOwn;
const LETTERS = new Intl.Segmenter('und', { granularity: 'grapheme' }), segment = Intl.Segmenter.prototype.segment;
const containing = Object.getPrototypeOf(LETTERS.segment('')).containing, LOOK_BACK = 60;
const FLAG = /[\ud83c\udde6-\uddff]/;
const trimText = String.prototype.trim, sliceText = String.prototype.slice;
const MAX_ITEMS = 20000, WEB = /^https?:\/\//i;

/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => call(exec, pattern, [text]) !== null;
/** @param {string} text @returns {string} */
export const trimmed = (text) => call(trimText, text, []);
/** @param {string} text @param {number} from @param {number} [to] @returns {string} */
export const cut = (text, from, to) => call(sliceText, text, [from, to]);
/** The text up to `end`. A letter keeps its accent and an emoji its parts: one that `end` falls inside is left out.
 * @param {string} text @param {number} end @returns {string} */
export function cutLetters(text, end) {
  let from = end > LOOK_BACK ? end - LOOK_BACK : 0;
  // Flags are pairs with nothing between them, so a row of them is counted from its first.
  while (from > 0 && matches(FLAG, text[from - 1])) from--;
  const near = cut(text, from, end + LOOK_BACK);
  const letter = call(containing, call(segment, LETTERS, [near]), [end - from]);
  return cut(text, 0, letter ? from + letter.index : end);
}
/** @template T @param {T[]} list @param {T} value */
export const push = (list, value) => {
  call(define, undefined, [list, list.length,
    { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);
};
/** @param {readonly string[]} list @returns {Names} */
export function names(list) {
  /** @type {Record<string, true>} */ const table = Object.create(null);
  for (const name of list) table[name] = true;
  return Object.freeze(table);
}
/** @param {Names} table @param {unknown} name */
export const listed = (table, name) => typeof name === 'string' && table[name] === true;
/** The text's rows. @param {string} text */
export function rowsOf(text) {
  /** @type {string[]} */ const rows = [];
  let from = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text[i] !== '\n') continue;
    push(rows, cut(text, from, i));
    from = i + 1;
  }
  return rows;
}
/** The parts that say something, joined. @param {readonly string[]} parts @param {string} gap */
export function joined(parts, gap) {
  let out = '';
  for (let i = 0; i < parts.length; i++) if (parts[i]) out += (out ? gap : '') + parts[i];
  return out;
}

/** @param {unknown} value @returns {Data | null} */
export const recordOf = (value) => value !== null && typeof value === 'object' && !isList(value) ? ownData(value)
  : null;
/** A list's own data at `i`, else undefined: a hole, an accessor or a trap gives none. @param {any} list
 * @param {number} i */
export function itemAt(list, i) {
  try {
    const entry = call(describe, undefined, [list, i]);
    return entry?.enumerable === true && call(hasOwn, undefined, [entry, 'value']) ? entry.value : undefined;
  } catch { return undefined; }
}
/** How many items a list has; none for any other value. @param {unknown} value */
export const sizeOf = (value) => { const size = ownLength(value); return size > 0 ? size : 0; };
/** A copy of a list's first `count` items. @param {unknown} value @param {number} count @returns {any[]} */
export function firstItems(value, count) {
  /** @type {any[]} */ const items = [];
  for (let i = 0; i < count; i++) push(items, itemAt(value, i));
  return items;
}
/** A list's first items, MAX_ITEMS at most. @param {unknown} value @returns {any[]} */
export function listItems(value) {
  /** @type {any[]} */ const items = [];
  const size = sizeOf(value);
  for (let i = 0; i < size && i < MAX_ITEMS; i++) push(items, itemAt(value, i));
  return items;
}

const INLINE = names(['br', 'break', 'hardBreak', 'hard-break', 'text', 'link', 'bold', 'italic', 'strong', 'em',
  'emphasis', 'underline', 'strike', 'strikethrough', 's', 'highlight', 'mark', 'sub', 'sup', 'mention', 'tag',
  'chip', 'blockref', 'valueref', 'wikilink']);
/** A run or a mark inside a line, never a block of its own. @param {unknown} type */
export const isInline = (type) => listed(INLINE, type);
/** A web address a reader can open. @param {unknown} value @returns {value is string} */
export const isWeb = (value) => typeof value === 'string' && matches(WEB, value);
