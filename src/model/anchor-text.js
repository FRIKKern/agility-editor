// Text rules heading-anchor.js applies to a heading's or a link's words, with every built-in taken at module load so
// a page that replaces a String, RegExp, Set or Intl.Segmenter member changes no name, label or binding. Each one
// answers what its shared counterpart answers for the same text: shortWords is short-label.js's shortLabel, slugBase
// is the name suggestAnchor starts from, and isFieldPath is binding.js's fieldPath as a yes or no.

const apply = Reflect.apply, exec = RegExp.prototype.exec;
const charCodeAt = String.prototype.charCodeAt, sliceText = String.prototype.slice;
const normalizeText = String.prototype.normalize, lowerText = String.prototype.toLowerCase;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment;
const containing = Object.getPrototypeOf(GRAPHEMES.segment('')).containing;

const WORD = /^[\p{L}\p{N}]$/u;
const MARK = /^\p{M}$/u;
const SPACE = /^\s$/;
const SEGMENT = /^[a-zA-Z_][a-zA-Z0-9_-]*$/;
// A label cut to this many graphemes, as shortLabel's default.
const LABEL_MAX = 48;

/** @param {RegExp} pattern @param {string} text */
export const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** @param {string} text @param {number} from @param {number} [to] @returns {string} */
const cut = (text, from, to) => apply(sliceText, text, to === undefined ? [from] : [from, to]);

/** @param {string} text @param {number} at */
const isSpace = (text, at) => matches(SPACE, cut(text, at, at + 1));

/** The code point of `text` at `at`, one or two units. @param {string} text @param {number} at */
export function pointAt(text, at) {
  const unit = apply(charCodeAt, text, [at]);
  if (unit >= 0xd800 && unit <= 0xdbff && at + 1 < text.length) {
    const next = apply(charCodeAt, text, [at + 1]);
    if (next >= 0xdc00 && next <= 0xdfff) return cut(text, at, at + 2);
  }
  return cut(text, at, at + 1);
}

/** Words folded to a name: no marks, lower case, letter and number runs joined by one `-`, at most `max` units and
 * never ending in `-`. @param {string} words @param {number} max */
export function slugBase(words, max) {
  const folded = apply(normalizeText, words, ['NFKD']);
  let bare = '';
  for (let at = 0; at < folded.length;) {
    const point = pointAt(folded, at);
    at += point.length;
    if (!matches(MARK, point)) bare += point;
  }
  const lower = apply(lowerText, bare, []);
  let base = '', gap = false;
  for (let at = 0; at < lower.length;) {
    const point = pointAt(lower, at);
    at += point.length;
    if (!matches(WORD, point)) gap = true;
    else {
      if (gap && base) base += '-';
      gap = false;
      base += point;
    }
  }
  base = cut(base, 0, max);
  return base && base[base.length - 1] === '-' ? cut(base, 0, base.length - 1) : base;
}

/** A label cut to 48 graphemes at a word, as shortLabel cuts it: whitespace runs become one space, a word cut that
 * keeps under half falls back to a plain cut, and a stop or comma before the ellipsis is dropped.
 * @param {string} label */
export function shortWords(label) {
  let words = '';
  for (let at = 0; at < label.length; at += 1) {
    if (!isSpace(label, at)) words += cut(label, at, at + 1);
    else if (at === 0 || !isSpace(label, at - 1)) words += ' ';
  }
  const segments = apply(segment, GRAPHEMES, [words]);
  let count = 0, end = 0;
  for (let at = 0; at < words.length; count += 1) {
    /** @type {string} */ const glyph = apply(containing, segments, [at]).segment;
    at += glyph.length;
    if (count < LABEL_MAX - 1) end = at;
  }
  if (count <= LABEL_MAX) return words;
  const head = cut(words, 0, end);
  let start = head.length;
  for (let at = head.length - 1; at >= 0; at -= 1) {
    if (!isSpace(head, at)) continue;
    start = at;
    while (start > 0 && isSpace(head, start - 1)) start -= 1;
    break;
  }
  const kept = cut(head, 0, start);
  let shown = kept.length * 2 >= head.length ? kept : head;
  const last = shown.length > 0 ? shown[shown.length - 1] : '';
  if ((last === '.' || last === ',' || last === ';' || last === ':')
    && !(shown.length > 1 && shown[shown.length - 2] === '.')) shown = cut(shown, 0, shown.length - 1);
  return `${shown}…`;
}

/** True when `field` is a dotted path of plain names a binding may read, as fieldPath accepts it.
 * @param {unknown} field */
export function isFieldPath(field) {
  if (typeof field !== 'string') return false;
  let from = 0;
  for (let at = 0; at <= field.length; at += 1) {
    if (at < field.length && field[at] !== '.') continue;
    const part = cut(field, from, at);
    if (!matches(SEGMENT, part) || part === '__proto__' || part === 'constructor' || part === 'prototype') return false;
    from = at + 1;
  }
  return true;
}
