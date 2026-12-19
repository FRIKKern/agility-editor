// The words mail-preview.js reads out of the mail: plain text from scalars, PortableDoc blocks and inline runs, the
// padding a preheader may end with, and the snippet each inbox sheet shows. It runs beside page code that may replace
// a String, RegExp, Array or Intl.Segmenter member, so it leans on none: every member is taken once, here, at load and
// called through the saved Reflect.apply. Loops are indexed, nothing is spread or iterated, and every key is read as
// own data, so a key planted on Object.prototype supplies no words.
import { isDataRecord } from '../model/intent.js';
import { field } from '../ops/mail-context.js';

const apply = Reflect.apply, construct = Reflect.construct, define = Reflect.defineProperty;
const protoOf = Reflect.getPrototypeOf, isArray = Array.isArray, SavedTypeError = TypeError;
const exec = RegExp.prototype.exec, slice = String.prototype.slice, trim = String.prototype.trim;
const trimEnd = String.prototype.trimEnd;
// The options have no prototype, so a key planted on Object.prototype (localeMatcher) is never read at load.
const GRAPHEMES = new Intl.Segmenter('und', /** @type {Intl.SegmenterOptions} */ (
  { __proto__: null, granularity: 'grapheme' }));
const segment = Intl.Segmenter.prototype.segment;
const iterate = protoOf(apply(segment, GRAPHEMES, ['']))[Symbol.iterator];
const next = /** @type {Iterator<Intl.SegmentData>} */ (protoOf(apply(iterate, apply(segment, GRAPHEMES, ['']), [])))
  .next;
const PAD_CHAR = /[\s\u034f\u00ad\u200b\u200c\u2060]/u;
const PAD_MARK = /[\u034f\u00ad\u200b\u200c\u2060\ufeff]|[\u00a0\u2007]{2}/u;
const SPACES = /[\s\p{Cc}]+/gu;
const VISIBLE = /[^\s\p{Default_Ignorable_Code_Point}]/u;

export { field as own };

/** Array.isArray, taken at load. @param {unknown} value @returns {value is unknown[]} */
export const isList = (value) => apply(isArray, undefined, [value]);

/** A fresh TypeError, built from the TypeError taken at load. @param {string} message @returns {never} */
export function fail(message) {
  throw construct(SavedTypeError, [message]);
}

/** Appends `value` as plain data: no Array.prototype setter runs. @template T @param {T[]} list @param {T} value */
export function push(list, value) {
  apply(define, undefined, [list, list.length, /** @type {PropertyDescriptor} */ (
    { __proto__: null, value, writable: true, enumerable: true, configurable: true })]);
}

/** Whether `pattern` matches `text`, by the saved exec. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** @param {string} text @param {number} start @param {number} [end] */
const cut = (text, start, end = text.length) => apply(slice, text, [start, end]);

/** Where a tail of padding characters starts. @param {string} text */
export function paddingStart(text) {
  let end = text.length;
  while (end > 0 && matches(PAD_CHAR, text[end - 1])) end--;
  return end;
}

/** Whether the padding a text ends with holds a mark only padding uses. @param {string} text */
export const padded = (text) => matches(PAD_MARK, cut(text, paddingStart(text)));

/** Each item's plain text, joined by `gap`. @param {unknown[]} list @param {string} gap */
function joined(list, gap) {
  let out = '';
  for (let i = 0; i < list.length; i += 1) out += (i ? gap : '') + plainText(list[i]);
  return out;
}

/** Display text from scalar values, PortableDoc blocks and inline runs. @param {unknown} value @returns {string} */
function plainText(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return '' + value;
  if (isList(value)) return joined(value, '');
  if (!isDataRecord(value)) return '';
  const blocks = field(value, 'blocks'), content = field(value, 'content');
  if (isList(blocks)) return joined(blocks, ' ');
  if (field(value, 'type') === 'doc' && isList(content)) return joined(content, ' ');
  return plainText(field(value, 'text') ?? content);
}

/** Every run of spaces and controls as one space. @param {string} text */
function collapsed(text) {
  let out = '', from = 0;
  SPACES.lastIndex = 0;
  for (let found = apply(exec, SPACES, [text]); found !== null; found = apply(exec, SPACES, [text])) {
    out += `${cut(text, from, found.index)} `;
    from = SPACES.lastIndex;
  }
  return out + cut(text, from);
}

/** The text a reader sees: padding at the tail trimmed, joiners and spacing inside graphemes kept, '' for no words.
 * @param {unknown} value */
export function readableText(value) {
  const raw = plainText(value);
  const text = apply(trim, collapsed(cut(raw, 0, paddingStart(raw))), []);
  return matches(VISIBLE, text) ? text : '';
}

/** The first of `values` with readable words, or ''. @param {unknown[]} values */
export function firstText(values) {
  for (let i = 0; i < values.length; i += 1) {
    const text = readableText(values[i]);
    if (text) return text;
  }
  return '';
}

/** The text cut to `limit` graphemes, the ellipsis one of them. A short snippet may leave room for inbox
 * continuation. @param {string} text @param {number} limit */
export function snippet(text, limit) {
  const steps = apply(iterate, apply(segment, GRAPHEMES, [text]), []);
  let count = 0, kept = '';
  for (let step = apply(next, steps, []); !step.done; step = apply(next, steps, [])) {
    if (count === limit) {
      return { text: `${apply(trimEnd, kept, [])}…`, limit, truncated: true, unusedCharacters: 0 };
    }
    count += 1;
    // Graphemes before the last one kept make the cut text: the ellipsis takes the last one's place.
    if (count < limit) kept += step.value.segment;
  }
  return { text, limit, truncated: false, unusedCharacters: limit - count };
}
