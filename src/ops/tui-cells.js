// Terminal cell widths and line wrapping. Every built-in a width or a wrap uses is taken at module load (the grapheme
// segmenter's segment, its iterator and next, RegExp exec, String codePointAt and slice, Object.defineProperty), so a
// page that later replaces one cannot change a width or a row. Text that is not a string reads as empty and a column
// count that is not a number as no limit, so no proxy trap, valueOf or toString ever runs. Glyph lists and rows are
// written as own data, so no Array.prototype setter sees them.
const apply = Reflect.apply, define = Object.defineProperty, prototypeOf = Object.getPrototypeOf;
const exec = RegExp.prototype.exec, codePointAt = String.prototype.codePointAt, slice = String.prototype.slice;
const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment;
const PROBE = apply(segment, GRAPHEMES, ['']);
const segmentsIterator = prototypeOf(PROBE)[Symbol.iterator];
const nextSegment = prototypeOf(apply(segmentsIterator, PROBE, [])).next;

/** Whether `pattern` matches `text`, through exec as it was at load. @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** Write `value` at `index` as own data. @template T @param {T[]} list @param {number} index @param {T} value */
const put = (list, index, value) => apply(define, undefined,
  [list, index, { __proto__: null, value, writable: true, enumerable: true, configurable: true }]);

/** The text's graphemes, read from the segmenter's own iterator results. @param {string} text */
function graphemes(text) {
  /** @type {string[]} */ const list = [];
  const iterator = apply(segmentsIterator, apply(segment, GRAPHEMES, [text]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    put(list, list.length, step.value.segment);
  }
  return list;
}

export const CONTROLS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff]/u;
const WIDE_FORMS = /[\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;
const EMOJI = /\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u;

/** A fixed cell policy for snapshots. Box drawing and other East Asian ambiguous glyphs occupy one cell. */
function glyphWidth(/** @type {string} */ glyph) {
  if (matches(EMOJI, glyph)) return 2;
  let cells = 0;
  // One code point at a time, as a string's iterator steps: a pair together, a lone surrogate alone.
  for (let at = 0; at < glyph.length;) {
    const size = apply(codePointAt, glyph, [at]) > 0xffff ? 2 : 1;
    const char = apply(slice, glyph, [at, at + size]);
    at += size;
    if (!matches(INVISIBLE, char)) {
      cells += matches(WIDE, char) || matches(WIDE_FORMS, char) || matches(WIDE_SUPPLEMENT, char) ? 2 : 1;
    }
  }
  return cells;
}

/** Cells `text` occupies; 0 for anything but a string. @param {unknown} text */
export function width(text) {
  if (typeof text !== 'string') return 0;
  const list = graphemes(text);
  let cells = 0;
  for (let index = 0; index < list.length; index++) cells += glyphWidth(list[index]);
  return cells;
}

const CJK = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const HYPHEN = /^[-\u2010]/u;
const DASH = /^[\u2013\u2014]/u;
const DIGIT = /^\p{Nd}/u;
const GLUE = /^[\u00a0\u2011\u202f\u2060\ufeff]/u;
const OPEN = /^[\p{Ps}\p{Pi}]/u;
const CLOSE = /^[\p{Pe}\p{Pf}!?.,:;、。！？：；…々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー]/u;
const IDEOGRAPHIC_SPACE = '\u3000';
const ZERO_WIDTH_SPACE = '\u200b';
const SOFT_HYPHEN = '\u00ad';

/** @param {string} left @param {string} right */
const joinsNumber = (left, right) => matches(HYPHEN, left) && matches(DIGIT, right);

/** The pane's break opportunities within a word, keeping punctuation and numeric hyphens attached. */
function canBreak(/** @type {string} */ left, /** @type {string} */ right, /** @type {boolean} */ afterInitial) {
  if (!left || matches(OPEN, left) || matches(CLOSE, right) || matches(HYPHEN, right) || matches(DASH, right)
    || matches(GLUE, left) || matches(GLUE, right) || joinsNumber(left, right)) return false;
  return matches(DASH, left) || (afterInitial && matches(HYPHEN, left)) || matches(CJK, left) || matches(CJK, right);
}

/** @typedef {{ segment: string, size: number, space: string, gapCells: number, suffix: string | undefined }} Glyph */

/** Graphemes with the gap and optional line-end suffix before each grapheme. @param {string} text */
function glyphs(text) {
  const list = graphemes(text);
  /** @type {Glyph[]} */ const items = [];
  let space = '', left = '', runLength = 0;
  /** @type {string | undefined} */ let suffix;
  for (let index = 0; index < list.length; index++) {
    const segment = list[index];
    if (segment === ' ' || segment === IDEOGRAPHIC_SPACE) {
      space = segment;
      suffix = '';
      continue;
    }
    if (segment === ZERO_WIDTH_SPACE || segment === SOFT_HYPHEN) {
      suffix = segment === ZERO_WIDTH_SPACE ? '' : suffix ?? '-';
      continue;
    }
    if (suffix === undefined && canBreak(left, segment, runLength > 1)) suffix = '';
    if (suffix !== undefined) runLength = 0;
    const gapCells = space === IDEOGRAPHIC_SPACE ? 2 : space.length;
    put(items, items.length, { segment, size: glyphWidth(segment), space, gapCells, suffix });
    left = segment;
    runLength++;
    space = '';
    suffix = undefined;
  }
  return items;
}

const trimEnd = String.prototype.trimEnd;
/** Keep indentation and blank lines. The frame pads each row to its full width.
 * @param {string} text @param {number} cols @param {boolean} [band] */
export function codeRows(text, cols, band = false) {
  const glyphs = graphemes(text), rows = /** @type {string[]} */ ([]);
  let line = '', used = 0;
  const flush = () => {
    put(rows, rows.length, apply(trimEnd, line, []));
    line = '';
    used = 0;
  };
  for (let i = 0; i < glyphs.length; i++) {
    const part = glyphs[i];
    if (part === '\n' || part === '\r' || part === '\r\n') { flush(); continue; }
    const glyph = matches(CONTROLS, part) ? ' ' : part, size = glyphWidth(glyph);
    for (let n = part === '\t' ? 4 : 1; n > 0; n--) {
      if (used && used + size > cols) flush();
      line += glyph;
      used += size;
    }
  }
  flush();
  // readBands cannot distinguish final blank lines from padding beside a taller pane.
  if (band) while (rows.length && !rows[rows.length - 1]) rows.length--;
  return rows;
}

/** Fill each line at break opportunities. Split an oversized run only at grapheme boundaries. Text that is not a
 * string wraps as empty; `cols` that is not a number sets no limit, as a missing one always has.
 * @param {unknown} text @param {unknown} cols */
export function wrap(text, cols) {
  const items = glyphs(typeof text === 'string' ? text : '');
  if (!items.length) return [''];
  const limit = typeof cols === 'number' ? cols : NaN;
  /** @type {string[]} */ const lines = [];
  for (let start = 0; start < items.length;) {
    let end = start, used = 0, lastBreak = -1, lastNumber = -1;
    for (; end < items.length; end++) {
      const { size, gapCells, suffix } = items[end];
      if (end > start && suffix !== undefined && used + suffix.length <= limit) lastBreak = end;
      const joined = end > start && suffix === undefined && joinsNumber(items[end - 1].segment, items[end].segment);
      if (joined) lastNumber = end;
      const cells = end === start ? size : size + gapCells;
      // A pane narrower than one wide grapheme still gives that grapheme its own row.
      if (end > start && used + cells > limit) break;
      used += cells;
    }
    let suffix = '';
    if (end < items.length && lastBreak !== -1) {
      end = lastBreak;
      suffix = items[end].suffix ?? '';
    } else if (end < items.length && lastNumber !== -1) {
      // An oversized number splits after its hyphen, so no row starts with what reads as a minus sign.
      end = lastNumber;
    } else if (end < items.length && end > start + 1 && items[end].suffix === '-') end--;
    let line = items[start].segment;
    for (let index = start + 1; index < end; index++) line += items[index].space + items[index].segment;
    put(lines, lines.length, line + suffix);
    start = end;
  }
  return lines;
}
