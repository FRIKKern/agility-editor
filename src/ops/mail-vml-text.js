// The text work the VML builders and auditor share: XML escaping, entity decoding and the email URL test, each run on
// the String, RegExp, Number and URL members mail-vml-read.js took at load, and the email-surface check.
import { normalizeSurfaceId } from '../model/surface-id.js';
import {
  apply, codeAt, cut, fromCodePoint, has, matches, parseInteger, parses, run, SavedRangeError, SavedTypeError,
  toNumber,
} from './mail-vml-read.js';

/** Each match of the global `re` in `text` replaced by `swap(match)`, by the saved exec, so no RegExp.prototype
 * Symbol.replace or live exec decides it. @param {RegExp} re @param {string} text
 * @param {(match: RegExpExecArray) => string} swap */
export function substitute(re, text, swap) {
  let out = '', last = 0;
  re.lastIndex = 0;
  for (let match = run(re, text); match !== null; match = run(re, text)) {
    out += cut(text, last, match.index) + swap(match);
    last = match.index + match[0].length;
    if (match[0].length === 0) re.lastIndex++;
  }
  return out + cut(text, last);
}

const ENTITY = { __proto__: null, '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
  '-': '&#45;', '\r': '&#13;' };
export const XML_CHAR = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\ud800-\udfff\ufffe\uffff]/u;
const NAMES = { __proto__: null, lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", colon: ':', Tab: '\t',
  NewLine: '\n' };
const ESCAPED = /[<>&"'\r]|-(?=-)/g;
const REFERENCE = /&(#x[\da-f]+|#\d+|[a-z]+);/gi;
const HEX_REFERENCE = /^#x/i;
const HTTP = /^https?:\/\/[^/?#]/i;
const MAILTO = /^mailto:[^/?#]/i;
const URL_BREAK = /[\s\\\x00-\x1f\x7f-\x9f]/u;

/** @param {unknown} surface */
export function emailSurface(surface) {
  if (normalizeSurfaceId(surface) !== 'email') throw new SavedRangeError('Expected email or mail');
}

/** XML-compatible text with markup characters and `--` escaped. @param {unknown} value */
export function escape(value) {
  if (typeof value !== 'string' || matches(XML_CHAR, value)) throw new SavedTypeError('Expected XML-compatible text');
  return substitute(ESCAPED, value, (match) => ENTITY[match[0]]);
}

/** Text with its character references decoded. @param {string} value */
export function decode(value) {
  return substitute(REFERENCE, value, (match) => {
    const entity = match[0], name = match[1];
    if (codeAt(name, 0) !== 35) return has(NAMES, name) ? NAMES[name] : entity;
    const point = matches(HEX_REFERENCE, name) ? apply(parseInteger, undefined, [cut(name, 2), 16])
      : toNumber(cut(name, 1));
    return point <= 0x10ffff ? apply(fromCodePoint, undefined, [point]) : '\0';
  });
}

/** Whether `value` is an http(s) URL, or a mailto URL when it is no image. @param {unknown} value
 * @param {boolean} [image] */
export function safeUrl(value, image = false) {
  return typeof value === 'string' && (matches(HTTP, value) || !image && matches(MAILTO, value)) &&
    !matches(URL_BREAK, value) && parses(value);
}
