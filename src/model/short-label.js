// Labels cut short. They run beside page code that may replace a String, RegExp, Array or Intl member, so they lean
// on none: Reflect.apply, slice, charCodeAt and the grapheme iterator are taken once, here, and every loop is indexed.

const apply = Reflect.apply;
const isSafeInteger = Number.isSafeInteger;
const slice = String.prototype.slice;
const charCodeAt = String.prototype.charCodeAt;
const segment = Intl.Segmenter.prototype.segment;
const GRAPHEMES = new Intl.Segmenter('und', /** @type {Intl.SegmenterOptions} */ (
  /** @type {unknown} */ ({ __proto__: null, granularity: 'grapheme' })));
const PROBE = apply(segment, GRAPHEMES, ['']);
const segments = PROBE[Symbol.iterator];
const nextSegment = Object.getPrototypeOf(apply(segments, PROBE, [])).next;

/** Whether a UTF-16 unit is one `\s` matches: white space or a line end. @param {number} code */
function isSpace(code) {
  return (code >= 9 && code <= 13) || code === 32 || code === 160 || code === 5760 || (code >= 8192 && code <= 8202)
    || code === 8232 || code === 8233 || code === 8239 || code === 8287 || code === 12288 || code === 65279;
}

/** @param {string} text @param {number} at */
const spaceAt = (text, at) => isSpace(apply(charCodeAt, text, [at]));

/** The text with each run of white space as one space, as `replace(/\s+/g, ' ')` gives. @param {string} text */
export function fold(text) {
  const length = text.length;
  let words = '', start = 0;
  for (let i = 0; i < length; i++) {
    if (!spaceAt(text, i)) continue;
    let end = i + 1;
    while (end < length && spaceAt(text, end)) end++;
    words += `${apply(slice, text, [start, i])} `;
    start = end;
    i = end - 1;
  }
  return start === 0 ? text : words + apply(slice, text, [start, length]);
}

/** The text without white space at either end, as `trim()` gives; '' for anything but a string.
 * @param {unknown} text @returns {string} */
export function trimSpace(text) {
  if (typeof text !== 'string') return '';
  let start = 0, end = text.length;
  while (start < end && spaceAt(text, start)) start++;
  while (end > start && spaceAt(text, end - 1)) end--;
  return apply(slice, text, [start, end]);
}

/** Where the words' first `max - 1` graphemes end, or -1 when the words have no more than `max` graphemes.
 * @param {string} words @param {number} max */
function headEnd(words, max) {
  const all = apply(segment, GRAPHEMES, [words]);
  const iterator = apply(segments, all, []);
  let count = 0, end = 0;
  for (let step = apply(nextSegment, iterator, []); step.done !== true; step = apply(nextSegment, iterator, [])) {
    count++;
    if (count === max) end = step.value.index;
    if (count > max) return end;
  }
  return -1;
}

/** The text up to its last run of white space, as `replace(/\s+\S*$/, '')` gives. @param {string} text */
function beforeLastSpace(text) {
  let end = text.length;
  while (end > 0 && !spaceAt(text, end - 1)) end--;
  if (end === 0) return text;
  while (end > 0 && spaceAt(text, end - 1)) end--;
  return apply(slice, text, [0, end]);
}

/** Whether the text ends in one of `marks` (UTF-16 units) not after a full stop, so an ellipsis keeps its dots.
 * @param {string} text @param {string} marks */
function endsInStop(text, marks) {
  const length = text.length;
  if (length === 0) return false;
  const last = apply(charCodeAt, text, [length - 1]);
  let mark = false;
  for (let i = 0; i < marks.length; i++) mark = mark || last === apply(charCodeAt, marks, [i]);
  return mark && (length < 2 || apply(charCodeAt, text, [length - 2]) !== 46);
}

/** Cut a label to `max` graphemes (48 unless given) at a word, never inside a grapheme; keep a plain cut when the
 * word cut keeps < half. A cut after a sentence's end drops its stop or comma, so the ellipsis never follows one.
 * A label that is not a string is ''; a `max` that is not a whole number from 1 is 48.
 * @param {string} label @param {number} [max] */
export function shortLabel(label, max = 48) {
  if (typeof label !== 'string') return '';
  const limit = typeof max === 'number' && isSafeInteger(max) && max >= 1 ? max : 48;
  const words = fold(label);
  const end = headEnd(words, limit);
  if (end < 0) return words;
  const head = apply(slice, words, [0, end]);
  const cut = beforeLastSpace(head);
  const kept = cut.length * 2 >= head.length ? cut : head;
  return `${endsInStop(kept, '.,;:') ? apply(slice, kept, [0, kept.length - 1]) : kept}…`;
}

/** A name without the full stop that ends its sentence, so a dash or a verb can follow it; an ellipsis keeps its dots.
 * A name that is not a string is ''. @param {string} name */
export const withoutStop = (name) => {
  if (typeof name !== 'string') return '';
  return endsInStop(name, '.') ? apply(slice, name, [0, name.length - 1]) : name;
};
