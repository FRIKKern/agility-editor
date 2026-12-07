// Synthetic text geometry for preflight on web and terminal surfaces.

/** @typedef {{ type?: string, heading?: unknown, text?: unknown, content?: unknown }} TextFields */
/** @typedef {TextFields | string | null | undefined} TextBlock */
/** @typedef {{ surface?: 'web' | 'tui', zoom?: number, copyScale?: number }} TextFitOptions */
/** @typedef {TextFitOptions & { width?: number }} MeasureOptions */
/** @typedef {{ width: number, height: number }} TextRect */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/u;
// Collapse breakable spaces while keeping nonbreaking spaces inside a token.
const SPACE = /[^\S\u00a0\u2007\u202f]+/u;
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{M}]+$/u;
const EMOJI = /\p{Emoji_Presentation}|\p{Regional_Indicator}|\uFE0F|\u20E3/u;
// Common full-width glyphs: Hangul, CJK ideographs and punctuation, kana, and full-width forms.
const WIDE = /^[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f]/u;
const WIDE_FORMS = /^[\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;

/** @param {string} word */
function glyphColumns(word) {
  let columns = 0;
  for (const { segment } of GRAPHEMES.segment(word)) {
    if (INVISIBLE.test(segment)) continue;
    columns += EMOJI.test(segment) || WIDE.test(segment) || WIDE_FORMS.test(segment) ? 2 : 1;
  }
  return columns;
}

/** @param {number} size @param {string} name @param {boolean} tui */
function validateSize(size, name, tui) {
  if (!Number.isFinite(size) || size < 0 || (tui && !Number.isInteger(size))) {
    throw new RangeError(`${name} must be a nonnegative size in ${tui ? 'whole cells' : 'pixels'}`);
  }
}

/**
 * Estimate whitespace wrapping with fixed glyph advances. Explicit line breaks are preserved.
 * Heading blocks prefer a string heading, followed by text and string content. Blank copy needs zero lines.
 * Width and height use visual pixels on web and whole columns and rows on TUI.
 * Width defaults to 360 pixels on web and 80 columns on TUI. Zoom 2 doubles the glyph advances and line height.
 * Copy scale 1.4 models localization by increasing inline advances by 40% at the same line height.
 * A token stays intact even if it exceeds the width. RTL changes alignment without changing the fit metrics.
 * @param {TextBlock} block
 * @param {MeasureOptions} [opts]
 */
export function measureTextBlock(block, opts = {}) {
  const { surface = 'web', zoom = 1, copyScale = 1 } = opts;
  if (surface !== 'web' && surface !== 'tui') throw new RangeError('surface must be web or tui');
  const tui = surface === 'tui';
  const { width = tui ? 80 : 360 } = opts;
  validateSize(width, 'width', tui);
  if (!Number.isFinite(zoom) || zoom <= 0) throw new RangeError('zoom must be positive and finite');
  if (!Number.isFinite(copyScale) || copyScale < 1) throw new RangeError('copyScale must be finite and at least 1');

  const fields = typeof block === 'string' ? { text: block } : block;
  const heading = fields?.type === 'heading' || typeof fields?.heading === 'string';
  const value = [fields?.heading, fields?.text, fields?.content].find((entry) => typeof entry === 'string') ?? '';
  const paragraphs = value.split(LINE_BREAK);
  const glyphWidth = tui ? 1 : heading ? 12 : 8;
  const lineHeight = (tui ? 1 : heading ? 28 : 20) * zoom;
  const widthFor = (columns) => {
    const size = columns * copyScale * glyphWidth * zoom;
    return tui ? Math.ceil(size) : size;
  };
  let lineCount = 0;
  let requiredWidth = 0;
  let maxTokenWidth = 0;

  for (const paragraph of paragraphs) {
    let line = 0;
    for (const word of paragraph.split(SPACE)) {
      const columns = glyphColumns(word);
      if (columns === 0) continue;
      maxTokenWidth = Math.max(maxTokenWidth, widthFor(columns));
      const joined = line + 1 + columns;
      if (line && widthFor(joined) > width) {
        requiredWidth = Math.max(requiredWidth, widthFor(line));
        lineCount += 1;
        line = 0;
      }
      line = line ? joined : columns;
    }
    requiredWidth = Math.max(requiredWidth, widthFor(line));
    if (line || paragraphs.length > 1) lineCount += 1;
  }

  const requiredHeight = lineCount * (tui ? Math.ceil(lineHeight) : lineHeight);
  return { lineCount, requiredHeight, requiredWidth, maxTokenWidth, horizontalOverflow: requiredWidth > width };
}

/**
 * The least number of tracks whose combined pitch fits the estimated height.
 * Row pitch uses the same visual units as the height, with zero tracks needed for blank copy.
 * @param {TextBlock} block
 * @param {number} colsOrPxWidth
 * @param {number} rowPitch
 * @param {TextFitOptions} [opts]
 */
export function computeMinRowsForText(block, colsOrPxWidth, rowPitch, opts = {}) {
  const tui = opts.surface === 'tui';
  validateSize(colsOrPxWidth, 'width', tui);
  validateSize(rowPitch, 'rowPitch', tui);
  if (rowPitch === 0) throw new RangeError('rowPitch must be positive');
  const { requiredHeight } = measureTextBlock(block, { ...opts, width: colsOrPxWidth });
  return Math.ceil(requiredHeight / rowPitch);
}

/**
 * Measure at the rect's width and report the additional height and width needed, in pixels or cells.
 * @param {TextBlock} block
 * @param {Readonly<TextRect>} rect
 * @param {TextFitOptions} [opts]
 */
export function detectTextClipping(block, rect, opts = {}) {
  const tui = opts.surface === 'tui';
  validateSize(rect.width, 'width', tui);
  validateSize(rect.height, 'height', tui);
  const measurement = measureTextBlock(block, { ...opts, width: rect.width });
  const verticalDelta = Math.max(0, measurement.requiredHeight - rect.height);
  const horizontalDelta = Math.max(0, measurement.requiredWidth - rect.width);
  return { ...measurement, verticalClipping: verticalDelta > 0, verticalDelta, horizontalDelta };
}
