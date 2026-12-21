// The text, URL and terminal-line helpers slot-map.js runs on its copies, on built-ins taken at load: no RegExp,
// String, Array, Number, URL or Intl member a page replaces later runs here, and every list grows by definition.
import { isDataRecord } from '../model/intent.js';
import { apply, charge, hasOwn, isArray, keysOf, push, put, refuse } from './slot-map-read.js';

/** @typedef {import('./slot-map-read.js').Reads} Reads */

const exec = RegExp.prototype.exec, startsWith = String.prototype.startsWith, slice = String.prototype.slice;
const codeAt = String.prototype.codePointAt, numberText = Number.prototype.toString;
const isSafeInteger = Number.isSafeInteger, SavedURL = URL, canParse = URL.canParse;
const SEGMENTER = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment;
/** @type {(this: Intl.Segments, index: number) => Intl.SegmentData} */
const containing = /** @type {Intl.Segments} */ (Reflect.getPrototypeOf(apply(segment, SEGMENTER, ['']))).containing;
const ASCII = /^[ -~]*$/, PRINTABLE = /^[ -~]$/u, VISIBLE = /[^\s\p{C}\p{Mark}]/u;
const BREAK = /\r\n|[\r\n\u2028\u2029]/gu, CONTROL = /[\p{Cc}\p{Bidi_Control}]/u;
const UNSAFE = /[\s\\\p{Cc}\p{Bidi_Control}]/u, SCHEME = /^[^/?#]*:/, WEB = /^https?:\/\//i;
const CONTACT = /^(?:mailto|tel):[^:]/i, DATA_IMAGE = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[\w+/]+={0,2}$/i;
const TEXT_KEYS = ['text', 'content', 'value', 'blocks'];

/** @param {RegExp} pattern @param {string} value */
export const matches = (pattern, value) => apply(exec, pattern, [value]) !== null;
/** @param {unknown} value @returns {value is string} */
export const visible = (value) => typeof value === 'string' && matches(VISIBLE, value);
/** @param {unknown} value @returns {value is number} */
export const positive = (value) => apply(isSafeInteger, undefined, [value]) && /** @type {number} */ (value) > 0;
/** @param {readonly unknown[]} list @param {unknown} value */
export function holds(list, value) {
  for (let i = 0; i < list.length; i += 1) if (list[i] === value) return true;
  return false;
}

/** The value as a record, with no key outside `keys` when given. @param {unknown} value @param {string} path
 * @param {readonly string[]} [keys] @returns {Record<string, unknown>} */
export function record(value, path, keys = undefined) {
  if (!isDataRecord(value)) refuse('slot-shape', path, 'Expected record');
  if (keys) {
    const names = apply(keysOf, undefined, [value]);
    for (let i = 0; i < names.length; i += 1) {
      if (!holds(keys, names[i])) refuse('slot-unmapped', `${path}.${names[i]}`, 'Unmapped entry');
    }
  }
  return /** @type {Record<string, unknown>} */ (value);
}

/** The listed keys `data` holds, in that order, as a new ordinary record. @param {Record<string, unknown>} data
 * @param {readonly string[]} keys */
export function pick(data, keys) {
  /** @type {Record<string, unknown>} */ const out = {};
  for (let i = 0; i < keys.length; i += 1) {
    if (apply(hasOwn, undefined, [data, keys[i]])) put(out, keys[i], data[keys[i]]);
  }
  return out;
}

/** The plain text of a slot value. @param {Reads} reads @param {unknown} value @param {string} path
 * @returns {string} */
export function textOf(reads, value, path) {
  charge(reads);
  if (typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number') return '' + value;
  if (apply(isArray, undefined, [value])) {
    const list = /** @type {unknown[]} */ (value);
    let out = '';
    for (let i = 0; i < list.length; i += 1) out += textOf(reads, list[i], `${path}[${i}]`);
    return out;
  }
  const data = record(value, path), names = apply(keysOf, undefined, [data]);
  /** @type {string[]} */ const payload = [];
  for (let i = 0; i < names.length; i += 1) {
    if (names[i] !== 'id' && names[i] !== 'type' && names[i] !== 'level') push(payload, names[i]);
  }
  const key = payload.length ? payload[0] : undefined;
  if (payload.length !== 1 || !holds(TEXT_KEYS, key)) refuse('slot-text', path, 'Invalid text');
  if (key !== 'blocks') return textOf(reads, data[/** @type {string} */ (key)], path);
  const blocks = data.blocks;
  if (!apply(isArray, undefined, [blocks])) refuse('slot-text', path, 'Expected a block list');
  const parts = /** @type {unknown[]} */ (blocks);
  let out = '';
  for (let i = 0; i < parts.length; i += 1) out += (i ? '\n' : '') + textOf(reads, parts[i], path);
  return out;
}

/** The text's lines, split as String.prototype.split splits on BREAK. @param {string} text */
function split(text) {
  /** @type {string[]} */ const lines = [];
  let from = 0;
  BREAK.lastIndex = 0;
  for (let match = apply(exec, BREAK, [text]); match !== null; match = apply(exec, BREAK, [text])) {
    push(lines, apply(slice, text, [from, match.index]));
    from = match.index + match[0].length;
  }
  push(lines, apply(slice, text, [from]));
  return lines;
}

/** Each code point of `value`, in order. @param {string} value */
function codePoints(value) {
  /** @type {string[]} */ const points = [];
  for (let i = 0; i < value.length;) {
    const size = /** @type {number} */ (apply(codeAt, value, [i])) > 0xffff ? 2 : 1;
    push(points, apply(slice, value, [i, i + size]));
    i += size;
  }
  return points;
}

/** `part` with each code point outside printable ASCII written as \u{hex}, one cell per character. */
function escaped(/** @type {string} */ part) {
  const points = codePoints(part);
  /** @type {string[]} */ const out = [];
  for (let i = 0; i < points.length; i += 1) {
    if (matches(PRINTABLE, points[i])) push(out, points[i]);
    else {
      const hex = `\\u{${apply(numberText, apply(codeAt, points[i], [0]), [16])}}`;
      for (let j = 0; j < hex.length; j += 1) push(out, hex[j]);
    }
  }
  return out;
}

/** The text in terminal lines of at most `cols` cells, by grapheme. @param {string} text @param {number} cols
 * @param {boolean} [ascii] @returns {string[]} */
export function linesFor(text, cols, ascii = false) {
  const breaks = split(text);
  /** @type {string[]} */ const out = [];
  for (let b = 0; b < breaks.length; b += 1) {
    const line = breaks[b], segments = apply(segment, SEGMENTER, [line]);
    /** @type {string[]} */ const lines = [''];
    let used = 0;
    for (let at = 0; at < line.length;) {
      const part = /** @type {string} */ (apply(containing, segments, [at]).segment);
      at += part.length;
      const plain = matches(ASCII, part), cells = plain ? part.length : 2 * codePoints(part).length;
      const escape = (ascii && !plain) || matches(CONTROL, part) || cells > cols;
      /** @type {string[]} */ const pieces = escape ? escaped(part) : [part];
      for (let i = 0; i < pieces.length; i += 1) {
        const width = escape ? 1 : cells;
        if (used + width > cols) {
          push(lines, '');
          used = 0;
        }
        put(lines, lines.length - 1, lines[lines.length - 1] + pieces[i]);
        used += width;
      }
    }
    for (let i = 0; i < lines.length; i += 1) push(out, lines[i]);
  }
  return out;
}

/** A safe destination, else the slot-url refusal. @param {unknown} value @param {string} path @param {string} [kind]
 * @returns {string} */
export function url(value, path, kind = '') {
  const plain = typeof value === 'string' && value !== '' && !matches(UNSAFE, value);
  const parses = () => apply(canParse, SavedURL, [value]);
  if (plain && !apply(startsWith, value, ['//']) && (!matches(SCHEME, value) || (matches(WEB, value) && parses()) ||
    (kind === 'link' && matches(CONTACT, value) && parses()) || (kind === 'image' && matches(DATA_IMAGE, value)))) {
    return value;
  }
  return refuse('slot-url', path, 'Unsafe destination');
}
