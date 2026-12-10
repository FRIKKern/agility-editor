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
const GLUE = /^[\u00a0\u2011\u202f\u2060\ufeff]/u;
const OPEN = /^[\p{Ps}\p{Pi}]/u;
const CLOSE = /^[\p{Pe}\p{Pf}!?.,:;、。！？：；…々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー]/u;

/** The pane's UAX #14 opportunities within a word: after hyphens and around CJK, keeping punctuation attached. */
function canBreak(/** @type {string} */ left, /** @type {string} */ right, /** @type {boolean} */ afterInitial) {
  if (!left || OPEN.test(left) || CLOSE.test(right) || HYPHEN.test(right) || GLUE.test(left) || GLUE.test(right))
    return false;
  return (afterInitial && HYPHEN.test(left)) || CJK.test(left) || CJK.test(right);
}

/** Yield unbreakable runs and the space, if any, between them. @param {string} text */
function* words(text) {
  let glyphs = [], cells = 0, gap = '', left = '';
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (segment === ' ' || (glyphs.length && canBreak(left, segment, glyphs.length > 1))) {
      if (glyphs.length) yield { glyphs, cells, gap };
      glyphs = [];
      cells = 0;
      gap = segment === ' ' ? ' ' : '';
    }
    left = segment;
    if (segment === ' ') continue;
    const size = glyphWidth(segment);
    glyphs.push({ segment, size });
    cells += size;
  }
  if (glyphs.length) yield { glyphs, cells, gap };
}

/** Fill each line at break opportunities. Split an oversized run only at grapheme boundaries. */
export function wrap(/** @type {string} */ text, /** @type {number} */ cols) {
  const lines = [];
  let line = '', used = 0;
  for (const { glyphs, cells, gap } of words(text)) {
    if (line && used + gap.length + cells > cols) {
      lines.push(line);
      line = '';
      used = 0;
    }
    if (line) {
      line += gap;
      used += gap.length;
    }
    for (const { segment, size } of glyphs) {
      if (line && used + size > cols) {
        lines.push(line);
        line = '';
        used = 0;
      }
      line += segment;
      used += size;
    }
  }
  lines.push(line);
  return lines;
}
