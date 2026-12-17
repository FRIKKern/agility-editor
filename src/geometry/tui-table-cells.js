import { measureTextBlock } from './text-fit.js';

// A terminal table's cells, rows and lists are read as own data: no getter or Array.prototype member runs, a
// prototype never supplies a cell, a field or a row, a list length is read once, and a hostile proxy is bad input
// whose own error never escapes. Lines are split, cleaned and cut into graphemes with no String, RegExp or
// segment-iterator member a page could replace after load.

/** @typedef {{ text: string, binding?: unknown, field?: unknown }} CellText */
/** @typedef {string | Readonly<CellText>} Cell */
/** @typedef {CellText & { lines: string[], textWidth: number, truncated: boolean }} FittedCell */
/** @typedef {{ segment: string, width: number }} Glyph */
/** @typedef {{ glyphs: Glyph[], width: number }} Line */
/** @typedef {{ source: Record<PropertyKey, unknown>, lines: Line[], textWidth: number }} PreparedCell */

// Taken once at load, so a page that replaces one later cannot change what a table reads, lays out or throws.
const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const create = Object.create;
const ownKeys = Reflect.ownKeys;
const apply = Reflect.apply;
const isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;
const mathMax = Math.max;
const SavedMap = Map;
const mapGet = Map.prototype.get;
const mapSet = Map.prototype.set;
const mapHas = Map.prototype.has;
const SavedTypeError = TypeError;
const exec = RegExp.prototype.exec;
const charCode = String.prototype.charCodeAt;
const segmentText = Intl.Segmenter.prototype.segment;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const containing = Object.getPrototypeOf(apply(segmentText, GRAPHEMES, [''])).containing;
// Where a reader keeps an object's own keys, beside its descriptors.
const KEYS = Symbol('own keys');

const ASCII = /^[\x20-\x7e]$/u;
const SPACE = /^\p{Zs}/u;
// Supplement the shared measurement with historic East Asian scripts and enclosed ideographs.
const EXTRA_WIDE = /^[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}]/u;
const ELLIPSIS = '…';

/** Puts `value` at `key` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @param {object} target @param {PropertyKey} key @param {unknown} value */
export function put(target, key, value) {
  const entry = create(null);
  entry.value = value;
  entry.writable = true;
  entry.enumerable = true;
  entry.configurable = true;
  define(target, key, entry);
}

/** @typedef {ReturnType<typeof reader>} Reader */

/**
 * One reader per plan: it describes each (object, key) at most once, and lists an object's own keys at most once,
 * so a proxy or a list that appears twice (a repeated row, columns that are also the rows) answers once.
 * A trap that throws is remembered as unreadable (null).
 */
export function reader() {
  const cache = new SavedMap();
  /** @param {object} value @param {PropertyKey} key @param {() => unknown} read */
  function once(value, key, read) {
    let byKey = apply(mapGet, cache, [value]);
    if (byKey === undefined) {
      byKey = new SavedMap();
      apply(mapSet, cache, [value, byKey]);
    }
    // An index and the key that names it are one field, as a property key is a string.
    const name = typeof key === 'number' ? `${key}` : key;
    if (!apply(mapHas, byKey, [name])) {
      let found = null;
      try {
        found = read();
      } catch {
        found = null;
      }
      apply(mapSet, byKey, [name, found]);
    }
    return apply(mapGet, byKey, [name]);
  }
  /** The own descriptor at `key`: undefined when there is none, null when a trap throws.
   * @param {object} value @param {PropertyKey} key @returns {PropertyDescriptor | null | undefined} */
  const entry = (value, key) => once(value, key, () => describe(value, key));
  /** The own keys, or null when a trap throws. @param {object} value @returns {(string | symbol)[] | null} */
  const keys = (value) => once(value, KEYS, () => ownKeys(value));
  /** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
   * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
  function own(value, key, enumerable = true) {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    const found = entry(value, key);
    if (found === null || found === undefined || !hasOwn(found, 'value')) return undefined;
    return !enumerable || found.enumerable === true ? found.value : undefined;
  }
  /** A list's own length when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
  function lengthOf(list) {
    let isList = false;
    try {
      isList = isArray(list);
    } catch {
      return -1;
    }
    const length = isList ? own(list, 'length', false) : -1;
    return isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
  }
  return { entry, keys, own, lengthOf };
}

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** A control or bidi control code unit, which a cell shows as a replacement glyph. @param {number} c */
const hidden = (c) => c < 0x20 || (c >= 0x7f && c <= 0x9f) || c === 0x61c || c === 0x200e || c === 0x200f
  || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);

/** @param {string} segment */
function glyphWidth(segment) {
  if (matches(ASCII, segment)) return 1;
  // Text fit folds spacing for prose. Tables keep every space, including the fullwidth form.
  if (segment[0] === '　' || matches(EXTRA_WIDE, segment)) return 2;
  if (matches(SPACE, segment)) return 1;
  return measureTextBlock(segment, { surface: 'tui' }).requiredWidth;
}

/** @param {string} display @returns {Line} */
function glyphLine(display) {
  /** @type {Glyph[]} */ const glyphs = [];
  let width = 0;
  const segments = display === '' ? null : apply(segmentText, GRAPHEMES, [display]);
  for (let i = 0; i < display.length;) {
    const segment = apply(containing, segments, [i]).segment;
    const glyph = { segment, width: glyphWidth(segment) };
    put(glyphs, glyphs.length, glyph);
    width += glyph.width;
    i += segment.length;
  }
  return { glyphs, width };
}

/** Hard lines (CRLF, CR, LF, LS or PS end one), tabs as four spaces, controls as a replacement glyph.
 * @param {string} text */
function linesOf(text) {
  /** @type {Line[]} */ const lines = [];
  let line = '';
  for (let i = 0; i < text.length; i++) {
    const c = apply(charCode, text, [i]);
    if (c === 10 || c === 13 || c === 0x2028 || c === 0x2029) {
      put(lines, lines.length, glyphLine(line));
      line = '';
      if (c === 13 && i + 1 < text.length && apply(charCode, text, [i + 1]) === 10) i++;
    } else {
      line += c === 9 ? '    ' : hidden(c) ? '�' : text[i];
    }
  }
  put(lines, lines.length, glyphLine(line));
  return lines;
}

/** A cell's own enumerable data fields, `text` as read once; a trap that throws makes the cell unreadable.
 * @param {Reader} read @param {unknown} cell @param {string} text */
function sourceOf(read, cell, text) {
  /** @type {Record<PropertyKey, unknown>} */ const source = create(null);
  if (typeof cell !== 'string') {
    const keys = read.keys(/** @type {object} */ (cell));
    if (keys === null) throw new SavedTypeError('table cells need text');
    for (let i = 0; i < keys.length; i++) {
      const entry = read.entry(/** @type {object} */ (cell), keys[i]);
      if (entry === null) throw new SavedTypeError('table cells need text');
      if (entry !== undefined && entry.enumerable === true && hasOwn(entry, 'value')) {
        put(source, keys[i], entry.value);
      }
    }
  }
  put(source, 'text', text);
  return source;
}

/** @param {Reader} read @param {unknown} cell @returns {PreparedCell} */
export function prepareCell(read, cell) {
  const text = typeof cell === 'string' ? cell : read.own(cell, 'text');
  if (typeof text !== 'string') throw new SavedTypeError('table cells need text');
  const source = sourceOf(read, cell, text);
  const lines = linesOf(text);
  let textWidth = 0;
  for (let i = 0; i < lines.length; i++) textWidth = mathMax(textWidth, lines[i].width);
  return { source, lines, textWidth };
}

/** @param {PreparedCell} cell @param {number} width @param {boolean} wrap @returns {FittedCell} */
export function fitCell(cell, width, wrap) {
  /** @type {string[]} */ const lines = [];
  let truncated = false;
  for (let l = 0; l < cell.lines.length; l++) {
    const line = cell.lines[l];
    const limit = !wrap && line.width > width ? width - 1 : width;
    let text = '';
    let used = 0;
    for (let g = 0; g < line.glyphs.length; g++) {
      const glyph = line.glyphs[g];
      if (used + glyph.width > limit) {
        if (!wrap) {
          text += ELLIPSIS;
          truncated = true;
          break;
        }
        if (used) {
          put(lines, lines.length, text);
          text = '';
          used = 0;
        }
      }
      if (glyph.width > width) {
        text += ELLIPSIS;
        used += 1;
        truncated = true;
      } else {
        text += glyph.segment;
        used += glyph.width;
      }
    }
    put(lines, lines.length, text);
  }
  return /** @type {FittedCell} */ ({ ...cell.source, lines, textWidth: cell.textWidth, truncated });
}
