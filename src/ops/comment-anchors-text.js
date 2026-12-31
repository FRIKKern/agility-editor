// The text arithmetic of comment-anchors.js on strings it has already read: shared starts and ends, the one changed
// run between two texts, where a span survives a set of kept runs, where an exact quote lands and the spans a range
// makes over its target blocks. Every String and Math member is the one comment-anchors-read.js took at load.
import { append, code, cut, find, max, min } from './comment-anchors-read.js';

/** @typedef {import('./comment-anchors.js').Range} Range */
/** @typedef {import('./comment-anchors.js').Span} Span */
/** @typedef {import('./comment-anchors.js').TextEdit} TextEdit */
/** @typedef {import('./comment-anchors.js').KeptText} KeptText */
/** @typedef {import('./comment-anchors.js').Entry} Entry */

const CONTEXT = 24;
const characters = new Intl.Segmenter('und', { granularity: 'grapheme' });
const apply = Reflect.apply, segment = characters.segment, containing = characters.segment('').containing;
/** @param {string} text */
const parts = text => apply(segment, characters, [text]);
/** @param {Intl.Segments} list @param {number} at */
const startAt = (list, at) => apply(containing, list, [at])?.index ?? at;

/** How much of the shared end starts with a whole character. @param {Intl.Segments} list
 * @param {number} length @param {number} tail */
function wholeTail(list, length, tail) {
  const part = apply(containing, list, [length - tail]);
  return part.index === length - tail ? tail : length - part.index - part.segment.length;
}

/** @param {string} a @param {string} b */
function commonStart(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && code(a, i) === code(b, i)) i++;
  return i;
}

/** @param {string} a @param {string} b @param {number} limit */
function commonEnd(a, b, limit) {
  let i = 0;
  while (i < limit && code(a, a.length - 1 - i) === code(b, b.length - 1 - i)) i++;
  return i;
}

/** @param {string} before @param {string} after @returns {TextEdit[]} */
export function inferEdit(before, after) {
  let start = commonStart(before, after);
  if (start === before.length && start === after.length) return [];
  const left = parts(before), right = parts(after);
  start = min(startAt(left, start), startAt(right, start));
  let tail = commonEnd(before, after, min(before.length, after.length) - start);
  // A run of flags may pair up differently on the two sides.
  while (tail) {
    const kept = min(wholeTail(left, before.length, tail), wholeTail(right, after.length, tail));
    if (kept === tail) break;
    tail = kept;
  }
  return [{ start, end: before.length - tail, text: cut(after, start, after.length - tail) }];
}

/** @param {Range} span @param {KeptText[]} kept @returns {Range | undefined} */
export function survivingRange(span, kept) {
  let first, last;
  for (let i = 0; i < kept.length; i++) {
    const part = kept[i], start = max(span.start, part.start), end = min(span.end, part.end);
    if (start >= end) continue;
    first ??= start + part.shift;
    last = end + part.shift;
  }
  if (first !== undefined) return { start: first, end: last };
}

/** Exact quotes rank by matching adjacent context. An equal best score is ambiguous.
 * @param {Span} span @param {string} text @param {boolean} [whole] Recover whole characters after a guessed edit.
 * @returns {Range | undefined}
 */
export function locateQuote({ quote, prefix, suffix }, text, whole = false) {
  const list = whole && parts(text);
  let best, bestScore = -1;
  for (let start = find(text, quote, 0); start !== -1; start = find(text, quote, start + 1)) {
    const end = start + quote.length;
    if (list && (startAt(list, start) !== start || startAt(list, end) !== end)) continue;
    const head = cut(text, max(0, start - prefix.length), start);
    const score = commonEnd(prefix, head, head.length) + commonStart(suffix, cut(text, end, end + suffix.length));
    if (score > bestScore) {
      best = { start, end };
      bestScore = score;
    } else if (score === bestScore) {
      best = undefined;
    }
  }
  return best;
}

/** @param {Entry} entry @param {number} start @param {number} end @returns {Span} */
export function spanOf({ id, text }, start, end) {
  return {
    blockId: /** @type {string} */ (id), start, end, quote: cut(text, start, end),
    prefix: cut(text, max(0, start - CONTEXT), start), suffix: cut(text, end, end + CONTEXT),
  };
}

/** @param {Range} range @param {Entry[]} targets @param {Span[]} spans */
export function splitRange(range, targets, spans) {
  let offset = 0;
  for (let i = 0; i < targets.length; i++) {
    const block = targets[i], start = max(0, range.start - offset);
    const end = min(block.text.length, range.end - offset);
    if (start < end) append(spans, spanOf(block, start, end));
    offset += block.text.length;
  }
}

/** A validated span's read data as a span, its context kept only as strings ('' for anything else), so no value of
 * the caller's is measured or sliced. @param {Record<string, unknown>} span @returns {Span} */
export function spanFrom({ blockId, start, end, quote, prefix, suffix }) {
  return { blockId: /** @type {string} */ (blockId), start: /** @type {number} */ (start),
    end: /** @type {number} */ (end), quote: /** @type {string} */ (quote),
    prefix: typeof prefix === 'string' ? prefix : '', suffix: typeof suffix === 'string' ? suffix : '' };
}
