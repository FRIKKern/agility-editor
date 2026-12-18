// The rows a Terminal pane draws, shared by the renderer (tui-render.js) and the frame check (tui-frame-check.js).
// Every row starts at one indent (INDENT), so text, a figure stand-in, a link's "→", list markers, form rows and a
// callout's "▌" share one left edge. A heading is underlined by its level, a mark of its own for each, so a jump from
// level 2 to 4 shows: "═" under level 1, "─" under level 2 (and a heading without a valid level), then "┄" dashes,
// "·" dots, "~" waves and "^" carets under levels 3 to 6. Focus is the pane's heavy border (`┏━┓`), so it takes no
// row of its own.
// A heading's rows and a schema's field titles are read as own data: no getter, iterator or prototype member supplies
// one, a throwing proxy trap reads as no value, and a list longer than MAX_ROWS is no list. Every built-in is taken at
// load and rows are written by definition, so a page that later replaces one, or plants an index on Array.prototype,
// changes no row. A key, a column count or a lead that is not what it should be is never converted.
import { shortWords } from '../model/anchor-text.js';
import { INDENT } from './tui-callout.js';
import { width, wrap } from './tui-cells.js';

/** @typedef {import('../model/bound-display.js').FieldTitles} FieldTitles */

const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const isInteger = Number.isInteger, exec = RegExp.prototype.exec;
const trimText = String.prototype.trim, sliceText = String.prototype.slice, repeatText = String.prototype.repeat;

export { INDENT };
export const FIGURE = '[figure: ';
export const IMAGE = '[image: ';
/** @param {string} [type] */
export const mediaMarker = (type) => type === 'figure' || type === 'image' ? IMAGE : FIGURE;
/** A row of a figure's half-block art (tui-figure-art.js): its cells, nothing else. */
export const ART = /^▀+$/u;
export const DESTINATION = '→ ';
export const MEDIA = new Set(['figure', 'image', 'media', 'video', 'audio', 'embed']);
export const UNDERLINES = ['═', '─', '┄', '·', '~', '^'];
// The same marks, kept where no caller can reach them; each is one UTF-16 unit.
const MARKS = '═─┄·~^';
/** The most rows or field titles a list may hold. */
const MAX_ROWS = 65535;
// What fieldTitle folds to one space in a title: whitespace, controls and bidi controls, each one UTF-16 unit.
const FOLDED = /^[\s\p{Cc}\p{Bidi_Control}]$/u;

export const validCols = (/** @type {unknown} */ cols) =>
  apply(isSafeInteger, undefined, [cols]) && /** @type {number} */ (cols) >= 8;
export const validId = (/** @type {unknown} */ id) => typeof id === 'string' && apply(trimText, id, []).length > 0;

/** Puts `value` at `index` by definition; no setter runs. @param {unknown[]} list @param {number} index
 * @param {unknown} value */
const put = (list, index, value) => apply(define, undefined,
  [list, index, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);

/** Own data at `key`, else undefined; a getter never runs and a throwing trap reads as none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] @returns {unknown} */
function own(value, key, enumerable = true) {
  if (typeof value !== 'object' || value === null) return undefined;
  try {
    const entry = apply(describe, undefined, [value, key]);
    return entry !== undefined && apply(hasOwn, undefined, [entry, 'value'])
      && (!enumerable || entry.enumerable === true) ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** An array's own length up to MAX_ROWS, else -1. @param {unknown} list */
function lengthOf(list) {
  try {
    if (!apply(isArray, undefined, [list])) return -1;
  } catch {
    return -1;
  }
  const length = own(list, 'length', false);
  return typeof length === 'number' && length <= MAX_ROWS ? length : -1;
}

/** A title as fieldTitle folds it: each run of whitespace and controls one space, none at either end.
 * @param {string} title */
function fold(title) {
  let words = '', gap = false;
  for (let at = 0; at < title.length; at += 1) {
    const unit = apply(sliceText, title, [at, at + 1]);
    if (apply(exec, FOLDED, [unit]) !== null) gap = true;
    else {
      if (gap && words) words += ' ';
      gap = false;
      words += unit;
    }
  }
  return words;
}

/** The title the first entry named `key` gives it, folded and cut short, else `key`.
 * @param {string} key @param {unknown} fields */
function titleOf(key, fields) {
  const count = lengthOf(fields);
  for (let index = 0; index < count; index += 1) {
    const entry = own(fields, index);
    if (own(entry, 'name') !== key) continue;
    const title = own(entry, 'title');
    const words = typeof title === 'string' ? fold(title) : '';
    return words && words !== key ? shortWords(words) : key;
  }
  return key;
}

/** The badge rows of a bound pane: the field's title when the schema has one, else its key on one row; no rows for a
 * key that is not a string. @param {unknown} key @param {unknown} cols @param {FieldTitles | unknown} [fields] */
export function fieldRows(key, cols, fields) {
  if (typeof key !== 'string') return [];
  const title = titleOf(key, fields);
  if (title === key) return [`[field:${key}]`];
  return hang(`[field: ${title}]`, cols);
}

/** Wrap a marker row so its continuation rows hang one indent in, all within `cols`. A `cols` that is not a number
 * sets no limit, and a `first` that is not a string leads with nothing.
 * @param {unknown} text @param {unknown} cols @param {unknown} [first] what the first row starts with */
export function hang(text, cols, first = '') {
  const lines = wrap(text, typeof cols === 'number' ? cols - INDENT.length : undefined);
  const lead = typeof first === 'string' ? first : '';
  /** @type {string[]} */ const rows = [];
  for (let index = 0; index < lines.length; index += 1) put(rows, index, (index ? INDENT : lead) + lines[index]);
  return rows;
}

/** The rule under a heading's label rows, as wide as the widest of them; a row that is not own string data is no
 * row. @param {unknown} level @param {unknown} rows a list of label rows */
export function headingRule(level, rows) {
  const at = apply(isInteger, undefined, [level]) ? /** @type {number} */ (level) - 1 : -1;
  const glyph = at >= 0 && at < MARKS.length ? MARKS[at] : '─';
  const count = lengthOf(rows);
  let most = 0;
  for (let index = 0; index < count; index += 1) {
    const cells = width(own(rows, index));
    if (cells > most) most = cells;
  }
  return apply(repeatText, glyph, [most]);
}
