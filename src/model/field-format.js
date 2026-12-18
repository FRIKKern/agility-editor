// A stored field as single-line display text. Its config, choices and a stored list are read once per call as own
// data (field-format-read.js), and every built-in the text passes through is taken at module load: no regular
// expression's replace or split, no iterator, no destructuring and no prototype index decides an answer.
import {
  FieldFormatError, asRead, clean, cut, freshMemo, labelOf, listItems, normalized, put, readConfig, test, visible,
} from './field-format-read.js';
import { richText } from './rich-text.js';

export { FieldFormatError };

/** @typedef {'web' | 'email' | 'tui'} Surface */
/**
 * @typedef {{ fallback?: string, maxWidth?: number } & (
 *   { type: 'date' | 'number' | 'boolean' | 'url' | 'email' | 'rich-text' | 'portableDoc' } |
 *   { type: 'currency', currency?: string } |
 *   { type: 'enum', options: ChoiceOptions } |
 *   { type: 'list', options?: ChoiceOptions }
 * )} FieldFormat
 * @typedef {readonly string[] | Readonly<Record<string, string>>} ChoiceOptions
 */

const apply = Reflect.apply, construct = Reflect.construct, protoOf = Reflect.getPrototypeOf;
const toNumber = Number, toText = String, abs = Math.abs, isFinite = Number.isFinite, SavedBigInt = BigInt;
const SavedSet = Set, setHas = Set.prototype.has, indexOf = String.prototype.indexOf;
const padEnd = String.prototype.padEnd, padStart = String.prototype.padStart, repeat = String.prototype.repeat;

const SURFACES = construct(SavedSet, [['web', 'email', 'tui']]);
const MONTHS = Object.freeze(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
const GRAPHEMES = new Intl.Segmenter('en', { granularity: 'grapheme' });
const segmentOf = Intl.Segmenter.prototype.segment, SAMPLE = apply(segmentOf, GRAPHEMES, ['']);
const segmentsIterator = /** @type {(this: Intl.Segments) => Iterator<Intl.SegmentData>} */ (
  /** @type {Record<symbol, unknown>} */ (protoOf(SAMPLE))[Symbol.iterator]);
const nextSegment = /** @type {(this: Iterator<Intl.SegmentData>) => IteratorResult<Intl.SegmentData>} */ (
  /** @type {Record<string, unknown>} */ (protoOf(apply(segmentsIterator, SAMPLE, []))).next);
const WIDE = /^[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f]/u;
const WIDE_FORMS = /^[\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const EMOJI = /\p{Emoji_Presentation}|\p{Regional_Indicator}|\uFE0F|\u20E3/u;
const NONZERO = /[1-9]/, UNSAFE_URL = /[\s\\\p{Cc}\p{Cf}]|%(?![0-9a-fA-F]{2})/u;
const RELATIVE = /^(?:\/(?!\/)|[#?]|\.\.?\/)/;

/** @typedef {import('./field-format-read.js').FormatRead} FormatRead */

/** The text cut at each `sep`, as a fresh list. @param {string} text @param {string} sep */
function split(text, sep) {
  /** @type {string[]} */ const parts = [];
  let at = 0, next = apply(indexOf, text, [sep, 0]), count = 0;
  while (next >= 0) {
    put(parts, count++, cut(text, at, next));
    at = next + sep.length;
    next = apply(indexOf, text, [sep, at]);
  }
  put(parts, count, cut(text, at));
  return parts;
}

/** @param {unknown} value @param {Surface} surface */
function dateText(value, surface) {
  const iso = normalized('date', value);
  if (!iso || surface === 'tui') return iso;
  const parts = split(iso, '-'), year = parts[0], day = toNumber(parts[2]);
  const name = MONTHS[toNumber(parts[1]) - 1];
  return surface === 'email' ? `${day} ${name} ${year}` : `${name} ${day}, ${year}`;
}

/** Expand the number's shortest round-trip decimal into sign, whole digits and fraction. @param {number} value
 * @returns {string[]} */
function decimalParts(value) {
  const text = toText(abs(value)), e = apply(indexOf, text, ['e', 0]);
  const decimal = e < 0 ? text : cut(text, 0, e), exponent = e < 0 ? '0' : cut(text, e + 1);
  const dot = apply(indexOf, decimal, ['.', 0]);
  const whole = dot < 0 ? decimal : cut(decimal, 0, dot), fraction = dot < 0 ? '' : cut(decimal, dot + 1);
  const digits = whole + fraction;
  const point = whole.length + toNumber(exponent);
  const integral = point <= 0 ? '0' : apply(padEnd, cut(digits, 0, point), [point, '0']);
  const fractional = point < 0 ? apply(repeat, '0', [-point]) + digits : cut(digits, point);
  return [value < 0 ? '-' : '', integral, fractional];
}

/** @param {string} whole */
function grouped(whole) {
  const first = whole.length % 3 || 3;
  let out = cut(whole, 0, first);
  for (let at = first; at < whole.length; at += 3) out += ',' + cut(whole, at, at + 3);
  return out;
}

/** @param {string[]} parts @param {Surface} surface */
function showDecimal(parts, surface) {
  const integral = surface === 'tui' ? parts[1] : grouped(parts[1]), fraction = parts[2];
  return parts[0] + integral + (fraction ? '.' + fraction : '');
}

/** Round numeric money to the currency's minor unit, with decimal ties away from zero.
 * @param {number} value @param {string} sample @returns {string[]}
 */
function roundMoney(value, sample) {
  const dot = apply(indexOf, sample, ['.', 0]), scale = dot < 0 ? 0 : sample.length - dot - 1;
  const parts = decimalParts(value), fraction = parts[2];
  let units = parts[1] + apply(padEnd, cut(fraction, 0, scale), [scale, '0']);
  if (cut(fraction, scale, scale + 1) >= '5') {
    units = apply(padStart, toText(SavedBigInt(units) + 1n), [scale + 1, '0']);
  }
  const point = units.length - scale;
  return [test(NONZERO, units) ? parts[0] : '', cut(units, 0, point), cut(units, point)];
}

/** @param {unknown} value @param {string | false | undefined} zero @param {Surface} surface */
function currencyText(value, zero, surface) {
  const space = zero ? apply(indexOf, zero, [' ', 0]) : -1;
  const code = zero && space >= 0 ? cut(zero, 0, space) : undefined;
  if (typeof value === 'number' && apply(isFinite, undefined, [value]) && code) {
    return `${code} ${showDecimal(roundMoney(value, cut(/** @type {string} */ (zero), space + 1)), surface)}`;
  }
  const money = normalized('money', value);
  if (!money) return;
  const gap = apply(indexOf, money, [' ', 0]), currency = cut(money, 0, gap), amount = cut(money, gap + 1);
  if (code && code !== currency) return;
  const dot = apply(indexOf, amount, ['.', 0]);
  const whole = dot < 0 ? amount : cut(amount, 0, dot), fraction = dot < 0 ? '' : cut(amount, dot + 1);
  const parts = cut(whole, 0, 1) === '-' ? ['-', cut(whole, 1), fraction] : ['', whole, fraction];
  return `${currency} ${showDecimal(parts, surface)}`;
}

/** @param {unknown} value */
function urlText(value) {
  if (typeof value !== 'string' || test(UNSAFE_URL, value)) return;
  if (test(RELATIVE, value)) return value;
  return normalized('url', value);
}

/** @param {unknown} value @param {Map<string, string> | undefined} choices */
function choiceText(value, choices) {
  if (typeof value === 'string') return choices ? labelOf(choices, value) : value;
}

/** @param {unknown[] | null} items @param {Map<string, string> | undefined} choices @param {Surface} surface */
function listText(items, choices, surface) {
  if (items === null) return;
  let out = '';
  for (let index = 0; index < items.length; index++) {
    const label = clean(choiceText(items[index], choices) ?? '');
    if (!visible(label)) return;
    out += (index ? (surface === 'tui' ? '; ' : ', ') : '') + label;
  }
  return out;
}

/** @param {string} text @param {number | undefined} width @param {Surface} surface */
function fit(text, width, surface) {
  if (width === 0) return '';
  if (width === undefined) return text;
  const tui = surface === 'tui', segments = apply(segmentsIterator, apply(segmentOf, GRAPHEMES, [text]), []);
  let used = 0, end = 0;
  for (let step = apply(nextSegment, segments, []); !step.done; step = apply(nextSegment, segments, [])) {
    const segment = step.value.segment, index = step.value.index;
    used += tui && (test(WIDE, segment) || test(WIDE_FORMS, segment) || test(EMOJI, segment)) ? 2 : 1;
    if (used > width) return cut(text, 0, end) + (tui ? '~' : '…');
    if (used < width) end = index + segment.length;
  }
  return text;
}

/** @param {unknown} value @param {FormatRead} format @param {Surface} surface @param {() => unknown[] | null} list
 * @param {() => unknown} read */
function display(value, format, surface, list, read) {
  switch (format.type) {
    case 'date': return dateText(value, surface);
    case 'number':
      if (typeof value === 'number' && apply(isFinite, undefined, [value])) {
        return showDecimal(decimalParts(value), surface);
      }
      return;
    case 'currency': return currencyText(value, format.zero, surface);
    case 'boolean':
      if (typeof value === 'boolean') return surface === 'tui' ? (value ? 'true' : 'false') : value ? 'Yes' : 'No';
      return;
    case 'url': return urlText(value);
    case 'email': return normalized('email', value);
    case 'enum': return choiceText(value, format.choices);
    case 'list': return listText(list(), format.choices, surface);
    case 'rich-text':
    case 'portableDoc': return richText(read());
  }
}

/**
 * Format a stored field as single-line display text. Invalid or empty values use the fallback.
 * An optional maxWidth counts graphemes on Web and Email and estimated terminal cells on TUI.
 * Render the result as plain text. A currency code enables numeric amounts. Canonical money strings carry a code.
 * Lists contain ordered choice IDs or strings.
 * @param {unknown} value @param {FieldFormat} config @param {Surface} [surface]
 */
export function formatFieldValue(value, config, surface = 'web') {
  if (!apply(setHas, SURFACES, [surface])) throw new FieldFormatError('surface', 'expected web, email or tui');
  const memo = freshMemo(), format = readConfig(config, memo);
  const text = clean(display(value, format, surface, () => listItems(value, memo), () => asRead(value, memo)) ?? '');
  const fallback = typeof format.fallback === 'string' ? format.fallback : surface === 'tui' ? '-' : '—';
  const displayText = visible(text) ? text : clean(fallback);
  return fit(visible(displayText) ? displayText : '', /** @type {number | undefined} */ (format.maxWidth), surface);
}
