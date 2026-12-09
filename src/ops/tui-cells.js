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

/** Keep a space at a wrap point with the following glyph so removing pane padding recovers the text. */
export function wrap(/** @type {string} */ text, /** @type {number} */ cols) {
  const lines = [];
  let line = '', used = 0, space = '';
  for (const { segment } of GRAPHEMES.segment(text)) {
    if (segment === ' ') {
      space = ' ';
      continue;
    }
    const cells = space.length + glyphWidth(segment);
    if (line && used + cells > cols) {
      lines.push(line);
      line = '';
      used = 0;
    }
    line += space + segment;
    used += cells;
    space = '';
  }
  lines.push(line);
  return lines;
}
