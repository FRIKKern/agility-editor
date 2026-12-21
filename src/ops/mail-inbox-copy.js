// What an inbox shows before a message opens: the subject and preview text cut to a grapheme budget, and the hidden
// preheader (mail-preheader.js) that carries the preview. Every built-in these use is taken at module load (the
// grapheme segmenter, its segments and iterator, String slice, toWellFormed and repeat, Math.min and the TypeError a
// refusal throws), so a page that later replaces one cannot change a budget or the preheader's markup. A text or
// count that is not of its type is refused before any of it is read, so no proxy trap, valueOf or toString runs.
import { PREHEADER_SPACER, PREHEADER_STYLE } from './mail-preheader.js';

const apply = Reflect.apply, construct = Reflect.construct, freeze = Object.freeze;
const protoOf = Object.getPrototypeOf, ITERATOR = Symbol.iterator;
const sliceText = String.prototype.slice, wellFormed = String.prototype.toWellFormed;
const repeatText = String.prototype.repeat, least = Math.min, SavedTypeError = TypeError;
const segmentText = Intl.Segmenter.prototype.segment;

const GRAPHEMES = apply(construct, undefined, [Intl.Segmenter, ['und', { __proto__: null, granularity: 'grapheme' }]]);
// The segments' iterator and its next, taken from a first segmentation so later replacements are never looked up.
const SAMPLE = apply(segmentText, GRAPHEMES, ['']);
const iterate = apply(protoOf, undefined, [SAMPLE])[ITERATOR];
const nextSegment = apply(protoOf, undefined, [apply(iterate, SAMPLE, [])]).next;

// No prototype, and frozen: only these six characters are ever replaced, as mail-markup.js's escape replaces them.
const ENTITY = apply(freeze, undefined, [{
  __proto__: null, '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;', '\r': '&#13;',
}]);

/** Refuses a value that is not of `type` before any of it is read. @param {unknown} value @param {string} type
 * @param {string} what */
function check(value, type, what) {
  if (typeof value !== type) throw apply(SavedTypeError, undefined, [`${what} must be a ${type}`]);
}

/** `value` made well formed, with markup characters, quotes and carriage returns written as references, exactly as
 * mail-markup.js's escape writes them. @param {string} value */
function escaped(value) {
  /** @type {string} */ const whole = apply(wellFormed, value, []);
  let text = '', from = 0;
  for (let at = 0; at < whole.length; at++) {
    /** @type {string | undefined} */ const entity = ENTITY[whole[at]];
    if (entity === undefined) continue;
    text += apply(sliceText, whole, [from, at]) + entity;
    from = at + 1;
  }
  return from === 0 ? whole : text + apply(sliceText, whole, [from]);
}

/** `text` cut to `limit` graphemes, with how many it had. @param {string} text @param {number} limit */
export function budget(text, limit) {
  check(text, 'string', 'budget text');
  check(limit, 'number', 'budget limit');
  let sourceGraphemes = 0;
  let end = text.length;
  const segments = apply(iterate, apply(segmentText, GRAPHEMES, [text]), []);
  for (let step = apply(nextSegment, segments, []); !step.done; step = apply(nextSegment, segments, [])) {
    if (sourceGraphemes === limit) end = step.value.index;
    sourceGraphemes++;
  }
  /** @type {number} */ const graphemes = apply(least, undefined, [sourceGraphemes, limit]);
  return { text: apply(sliceText, text, [0, end]), graphemes, sourceGraphemes, limit };
}

/** @param {number} count */
export function spacer(count) {
  return { count, placement: /** @type {const} */ ('after-preheader') };
}

/** The hidden preheader that opens a message (mail-preheader.js): the text, escaped, then `count` spacers. With no
 * text the spacers alone keep the inbox from previewing the body's first words, which repeat the subject.
 * @param {string} text @param {number} count */
export function preheaderHtml(text, count) {
  check(text, 'string', 'preheader text');
  check(count, 'number', 'preheader spacer count');
  /** @type {string} */ const spacers = apply(repeatText, PREHEADER_SPACER, [count]);
  return `<div style="${PREHEADER_STYLE}" dir="auto">${escaped(text)}${spacers}</div>`;
}
