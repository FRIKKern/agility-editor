const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
export const CONTROLS = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;
const INVISIBLE = /[\p{Default_Ignorable_Code_Point}\p{Mark}]/u;
const WIDE = /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff]/u;
const WIDE_FORMS = /[\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const WIDE_SUPPLEMENT = /[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}]/u;

/** A fixed cell policy for snapshots. Box drawing and other East Asian ambiguous glyphs occupy one cell. */
function glyphWidth(/** @type {string} */ glyph) {
  if (/\p{Emoji_Presentation}|\u20e3|\p{Emoji}\ufe0f/u.test(glyph)) return 2;
  let cells = 0;
  for (const char of glyph) {
    if (!INVISIBLE.test(char)) cells += WIDE.test(char) || WIDE_FORMS.test(char) || WIDE_SUPPLEMENT.test(char) ? 2 : 1;
  }
  return cells;
}

export function width(/** @type {string} */ text) {
  let cells = 0;
  for (const { segment } of GRAPHEMES.segment(text)) cells += glyphWidth(segment);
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
const joinsNumber = (left, right) => HYPHEN.test(left) && DIGIT.test(right);

/** The pane's break opportunities within a word, keeping punctuation and numeric hyphens attached. */
function canBreak(/** @type {string} */ left, /** @type {string} */ right, /** @type {boolean} */ afterInitial) {
  if (!left || OPEN.test(left) || CLOSE.test(right) || HYPHEN.test(right) || DASH.test(right)
    || GLUE.test(left) || GLUE.test(right) || joinsNumber(left, right)) return false;
  return DASH.test(left) || (afterInitial && HYPHEN.test(left)) || CJK.test(left) || CJK.test(right);
}

/** Yield graphemes with the gap and optional line-end suffix before each grapheme. @param {string} text */
function* glyphs(text) {
  let space = '', left = '', runLength = 0;
  /** @type {string | undefined} */ let suffix;
  for (const { segment } of GRAPHEMES.segment(text)) {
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
    yield { segment, size: glyphWidth(segment), space, gapCells, suffix };
    left = segment;
    runLength++;
    space = '';
    suffix = undefined;
  }
}

/** Fill each line at break opportunities. Split an oversized run only at grapheme boundaries. */
export function wrap(/** @type {string} */ text, /** @type {number} */ cols) {
  const items = [...glyphs(text)];
  if (!items.length) return [''];
  const lines = [];
  for (let start = 0; start < items.length;) {
    let end = start, used = 0, lastBreak = -1, lastNumber = -1;
    for (; end < items.length; end++) {
      const { size, gapCells, suffix } = items[end];
      if (end > start && suffix !== undefined && used + suffix.length <= cols) lastBreak = end;
      const joined = end > start && suffix === undefined && joinsNumber(items[end - 1].segment, items[end].segment);
      if (joined) lastNumber = end;
      const cells = end === start ? size : size + gapCells;
      // A pane narrower than one wide grapheme still gives that grapheme its own row.
      if (end > start && used + cells > cols) break;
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
    lines.push(line + suffix);
    start = end;
  }
  return lines;
}
