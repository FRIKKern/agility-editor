// Synthetic text geometry for preflight on web and terminal surfaces.
// A block, its options and a rect are read as own enumerable data, each field once: a getter, a prototype or a proxy
// trap never supplies copy, a size or a surface, and a hostile proxy reads as no data instead of throwing. No
// prototype member a page can replace runs, and a size that leaves the finite range is refused as a RangeError.

/** @typedef {{ type?: string, heading?: unknown, text?: unknown, content?: unknown }} TextFields */
/** @typedef {TextFields | string | null | undefined} TextBlock */
/** @typedef {{ surface?: 'web' | 'tui', zoom?: number, copyScale?: number }} TextFitOptions */
/** @typedef {TextFitOptions & { width?: number }} MeasureOptions */
/** @typedef {{ width: number, height: number }} TextRect */
/** @typedef {{ surface: unknown, zoom: unknown, copyScale: unknown, width: unknown }} ReadOptions */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
// Collapse breakable spaces while keeping nonbreaking spaces inside a token.
const SPACE = /^[^\S   ]$/u;
const INVISIBLE = /^[\p{Cc}\p{Cf}\p{M}]+$/u;
const EMOJI = /\p{Emoji_Presentation}|\p{Regional_Indicator}|️|⃣/u;
// Common full-width glyphs: Hangul, CJK ideographs and punctuation, kana, and full-width forms.
const WIDE = /^[ᄀ-ᅟ〈〉⺀-꓏가-힣豈-﫿︐-﹯]/u;
const WIDE_FORMS = /^[！-｠￠-￦\u{20000}-\u{3fffd}]/u;

// Taken once, so a page that replaces one cannot change how copy is split, counted or sized.
const getOwn = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const apply = Reflect.apply;
const exec = RegExp.prototype.exec;
const slice = String.prototype.slice;
const segment = Intl.Segmenter.prototype.segment;
const containing = Object.getPrototypeOf(GRAPHEMES.segment('')).containing;
const finite = Number.isFinite;
const integer = Number.isInteger;
const max = Math.max;
const ceil = Math.ceil;
const Range = RangeError;

/** The own enumerable data value at `key`, read once, or undefined: a getter, a prototype or a trap that throws
 * supplies none. @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key) {
  if (value === null || typeof value !== 'object') return undefined;
  try {
    const prop = getOwn(value, key);
    return prop !== undefined && hasOwn(prop, 'value') && prop.enumerable === true ? prop.value : undefined;
  } catch {
    return undefined;
  }
}

/** @param {RegExp} pattern @param {string} text */
const matches = (pattern, text) => apply(exec, pattern, [text]) !== null;

/** The options' fields, each read once. Width is read only where the options give it, so options that are also the
 * rect are not read twice. @param {unknown} opts @param {boolean} sized @returns {ReadOptions} */
function optionsOf(opts, sized) {
  return { surface: own(opts, 'surface'), zoom: own(opts, 'zoom'), copyScale: own(opts, 'copyScale'),
    width: sized ? own(opts, 'width') : undefined };
}

/** @param {string} word */
function glyphColumns(word) {
  const segments = apply(segment, GRAPHEMES, [word]);
  let columns = 0;
  for (let at = 0; at < word.length;) {
    /** @type {string} */ const glyph = apply(containing, segments, [at]).segment;
    at += glyph.length;
    if (matches(INVISIBLE, glyph)) continue;
    columns += matches(EMOJI, glyph) || matches(WIDE, glyph) || matches(WIDE_FORMS, glyph) ? 2 : 1;
  }
  return columns;
}

/** @param {unknown} size @param {string} name @param {boolean} tui @returns {asserts size is number} */
function validateSize(size, name, tui) {
  if (typeof size !== 'number' || !finite(size) || size < 0 || (tui && !integer(size))) {
    throw new Range(`${name} must be a nonnegative size in ${tui ? 'whole cells' : 'pixels'}`);
  }
}

/** @param {string} ch */
const isBreak = (ch) => ch === '\n' || ch === '\r' || ch === ' ' || ch === ' ';

/** @param {TextBlock} block @param {ReadOptions} opts */
function measure(block, opts) {
  const surface = opts.surface === undefined ? 'web' : opts.surface;
  const zoom = opts.zoom === undefined ? 1 : opts.zoom;
  const copyScale = opts.copyScale === undefined ? 1 : opts.copyScale;
  if (surface !== 'web' && surface !== 'tui') throw new Range('surface must be web or tui');
  const tui = surface === 'tui';
  const width = opts.width === undefined ? (tui ? 80 : 360) : opts.width;
  validateSize(width, 'width', tui);
  if (typeof zoom !== 'number' || !finite(zoom) || zoom <= 0) throw new Range('zoom must be positive and finite');
  if (typeof copyScale !== 'number' || !finite(copyScale) || copyScale < 1) {
    throw new Range('copyScale must be finite and at least 1');
  }

  let heading = false;
  let value = '';
  if (typeof block === 'string') value = block;
  else {
    const head = own(block, 'heading');
    const text = own(block, 'text');
    const content = own(block, 'content');
    heading = own(block, 'type') === 'heading' || typeof head === 'string';
    value = typeof head === 'string' ? head : typeof text === 'string' ? text : typeof content === 'string' ? content
      : '';
  }
  const glyphWidth = tui ? 1 : heading ? 12 : 8;
  const lineHeight = (tui ? 1 : heading ? 28 : 20) * zoom;
  /** @param {number} columns */
  const widthFor = (columns) => {
    const size = columns * copyScale * glyphWidth * zoom;
    return tui ? ceil(size) : size;
  };
  const length = value.length;
  let breaks = 0;
  for (let i = 0; i < length; i += 1) {
    if (!isBreak(value[i])) continue;
    if (value[i] === '\r' && i + 1 < length && value[i + 1] === '\n') i += 1;
    breaks += 1;
  }
  let lineCount = 0;
  let requiredWidth = 0;
  let maxTokenWidth = 0;
  let line = 0;
  let start = 0;
  // A paragraph ends at each line break and at the end of the copy; a word ends at a breakable space too. Every
  // index read stays inside the copy, so no index on String.prototype is read.
  for (let i = 0; i <= length; i += 1) {
    const ch = i < length ? value[i] : '\n';
    const end = isBreak(ch);
    if (!end && !matches(SPACE, ch)) continue;
    const columns = i > start ? glyphColumns(apply(slice, value, [start, i])) : 0;
    if (columns !== 0) {
      maxTokenWidth = max(maxTokenWidth, widthFor(columns));
      const joined = line + 1 + columns;
      if (line && widthFor(joined) > width) {
        requiredWidth = max(requiredWidth, widthFor(line));
        lineCount += 1;
        line = 0;
      }
      line = line ? joined : columns;
    }
    if (end) {
      requiredWidth = max(requiredWidth, widthFor(line));
      if (line || breaks > 0) lineCount += 1;
      line = 0;
      if (ch === '\r' && i + 1 < length && value[i + 1] === '\n') i += 1;
    }
    start = i + 1;
  }

  const requiredHeight = lineCount * (tui ? ceil(lineHeight) : lineHeight);
  if (!finite(requiredHeight) || !finite(requiredWidth) || !finite(maxTokenWidth)) {
    throw new Range('zoom and copyScale must keep the measured size finite');
  }
  return { lineCount, requiredHeight, requiredWidth, maxTokenWidth, horizontalOverflow: requiredWidth > width };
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
  return measure(block, optionsOf(opts, true));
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
  const read = optionsOf(opts, false);
  const tui = read.surface === 'tui';
  validateSize(colsOrPxWidth, 'width', tui);
  validateSize(rowPitch, 'rowPitch', tui);
  if (rowPitch === 0) throw new Range('rowPitch must be positive');
  read.width = colsOrPxWidth;
  const rows = ceil(measure(block, read).requiredHeight / rowPitch);
  if (!finite(rows)) throw new Range('rowPitch must leave a finite number of rows');
  return rows;
}

/**
 * Measure at the rect's width and report the additional height and width needed, in pixels or cells.
 * @param {TextBlock} block
 * @param {Readonly<TextRect>} rect
 * @param {TextFitOptions} [opts]
 */
export function detectTextClipping(block, rect, opts = {}) {
  const read = optionsOf(opts, false);
  const tui = read.surface === 'tui';
  const width = own(rect, 'width');
  const height = own(rect, 'height');
  validateSize(width, 'width', tui);
  validateSize(height, 'height', tui);
  read.width = width;
  const m = measure(block, read);
  const verticalDelta = max(0, m.requiredHeight - height);
  const horizontalDelta = max(0, m.requiredWidth - width);
  return { lineCount: m.lineCount, requiredHeight: m.requiredHeight, requiredWidth: m.requiredWidth,
    maxTokenWidth: m.maxTokenWidth, horizontalOverflow: m.horizontalOverflow, verticalClipping: verticalDelta > 0,
    verticalDelta, horizontalDelta };
}
