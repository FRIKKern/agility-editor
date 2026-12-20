import { FACE_COUNT, kerned } from './reader-kern.js';
import { extraAdvance } from './reader-advances.js';
import { titleSpacing } from './reader-title.js';

// The neutral skin's editorial scale. These sizes belong to page content, independently of the
// controls around the canvas. The preview supplies 1% of its drawn width, including when it is
// capped by the editor. Published pages use the width of the browser.
export const NEUTRAL_TYPE = Object.freeze({
  body: '1rem',
  h1: 'clamp(2rem, 1.75rem + var(--agility-vw, 1vw), 2.5rem)',
  h2: 'clamp(1.5rem, 1.375rem + 0.625 * var(--agility-vw, 1vw), 1.875rem)',
  h3: 'clamp(1.25rem, 1.125rem + 0.5 * var(--agility-vw, 1vw), 1.5rem)',
  h4: '1.125rem',
});

export const TYPE_TOKENS = Object.entries(NEUTRAL_TYPE)
  .map(([name, size]) => `--agility-type-${name}: ${size};`).join('\n  ');

// A zero is wider than most letters. Use a normal reading column, then reduce it for dense runs of
// slim glyphs. Measure the narrowest 81-character window, since the average can hide a long narrow run.
// Advances are conservative estimates in thousandths of a zero for the reader fonts. Chrome checks the
// actual rendered lines. No script, inserted line breaks or duplicate text in the published document.
const COLUMN = 51, LIMIT = 80, WINDOW = LIMIT + 1;
const apply = Reflect.apply, contains = String.prototype.includes, floor = Math.floor, Widths = Uint16Array;
const codeAt = String.prototype.charCodeAt, upper = String.prototype.toUpperCase, min = Math.min;
const among = (group, char) => apply(contains, group, [char]);
const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
const segment = Intl.Segmenter.prototype.segment;
const probe = apply(segment, clusters, ['']);
const iterate = probe[Symbol.iterator];
const nextSegment = Object.getPrototypeOf(apply(iterate, probe, [])).next;

const Totals = Uint32Array;
const groupOf = (char) => {
  if (char && among(' \u2009\u200a\u202f', char)) return 0;
  if (char && among('fijlrt', char)) return 1;
  return char >= 'a' && char <= 'z' ? 2 : 3;
};
const glyphOf = (char) => {
  if (char === '\u2009') return 95;
  if (char === '\u200a') return 96;
  if (char === '\u202f') return 97;
  return char >= ' ' && char <= '~' ? apply(codeAt, char, [0]) - 32 : -1;
};

// Apply ch to the element that paints the words. Its computed font determines the
// advance of zero at the actual size and weight, including inherited and fluid sizes.
/** @typedef {'plain' | 'inline' | 'eyebrow' | 'padded' | 'cell'} Run */
/** @param {number} width @param {Run} run @param {boolean} unlisted */
function column(width, run, unlisted) {
  // Keep extra rounding room for optical sizing and italics in narrow runs.
  const safe = width < COLUMN - 0.5 ? floor(width - min(width, COLUMN - width) / 10) : width;
  // Tightening a glyph can push a window below 5ch. The previous smallest positive
  // cap was 4ch, so switching to tracking alone (5em) could widen it. A whole window
  // outside the tables always used 5em. Tracked eyebrows already include that much.
  const fallback = unlisted || run === 'eyebrow' ? '5em' : 'min(4ch, 5em)';
  const size = safe ? min(safe, COLUMN) + 'ch' : fallback;
  // A standalone heading or action is the grid cell. Only its border and padding sit
  // outside the text measure. Other padded elements measure the content box directly.
  if (run === 'cell') return `calc(${size} + 2 * var(--live-cell-padding) + 2px)`;
  // The eyebrow has 0.08em tracking on each transformed grapheme. Count only 5em
  // of the 6.4em between 81 letters. Never exceed the measured uppercase advances.
  if (run === 'eyebrow' && safe) return `calc(${safe}ch + 5em)`;
  return size;
}

const invisible = (char) => char === '\u200b' || char === '\ufeff' || char === '\u200c' || char === '\u200d';

// The same size also constrains generated alt text without narrowing a successfully loaded image.
/** @param {unknown} words @param {Run} [run] */
export function measureRun(words, run = 'plain') {
  if (typeof words !== 'string') return null;
  const text = run === 'eyebrow' ? apply(upper, words, []) : words;
  // Only the painted string can provide a fast negative check (ß expands to SS).
  if (text.length <= LIMIT) return null;
  const widths = new Widths(WINDOW * FACE_COUNT), totals = new Totals(FACE_COUNT);
  let narrowest = Infinity, count = 0, unlisted = 0, space = false;
  const iterator = apply(iterate, apply(segment, clusters, [text]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    const { segment: char, index } = step.value;
    // Segment first, so an emoji joined by ZWJ remains one grapheme.
    if (invisible(char[0])) continue;
    const blank = among(' \t\n\r\f', char[0]);
    if (blank && space) continue;
    space = blank;
    const slot = (count++ % WINDOW) * FACE_COUNT;
    let after = index + char.length;
    while (invisible(text[after])) after++;
    const group = groupOf(text[after]), glyph = glyphOf(blank ? ' ' : char[0]);
    const extra = glyph < 0 ? extraAdvance(char) : 0;
    unlisted = extra === undefined ? unlisted + 1 : 0;
    if (unlisted === WINDOW) {
      narrowest = 0;
      break;
    }
    // Every renderer must fit the narrowest whole window in any supported face.
    for (let face = 0; face < FACE_COUNT; face++) {
      const at = slot + face;
      const width = glyph < 0 ? extra ?? 0 : kerned(face, group, glyph);
      totals[face] += width - widths[at];
      widths[at] = width;
      if (count >= WINDOW && totals[face] < narrowest) narrowest = totals[face];
    }
  }
  if (count <= LIMIT) return null;
  // Stay strictly below the width needed to fit 81. For a window below 5ch,
  // give the glyphs space using tracking instead of collapsing the column. Eyebrows
  // already have 0.08em tracking. Preserve their authored spacing.
  const tracked = narrowest < 5000;
  const size = column(tracked ? 0 : floor((narrowest - 1) / 500) / 2, run, unlisted === WINDOW);
  return { size, spacing: tracked && run !== 'eyebrow' ? '0.125em' : '', full: narrowest > (COLUMN - 0.5) * 1000 };
}

// Preserve the width-only API for callers that do not need the full run style.
/** @param {unknown} words @param {Run} [run] */
export const measureWidth = (words, run = 'plain') => measureRun(words, run)?.size ?? '';

/** @param {unknown} words */
export const needsMeasure = (words) => measureWidth(words) !== '';

/** @param {unknown} words @param {string} [style] @param {Run} [run] @param {boolean} [title] */
export function measuredStyle(words, style = '', run = 'plain', title = false) {
  const measure = measureRun(words, run);
  if (!measure) return style;
  const { size, spacing } = measure;
  const box = run === 'inline' ? 'display: block; ' : run === 'padded' ? 'box-sizing: content-box; ' : '';
  const tracking = title && measure.full ? titleSpacing(words, WINDOW, COLUMN) : '';
  const track = spacing ? `letter-spacing: ${spacing}; ` : tracking;
  return (style ? style + ' ' : '') + box + track + `max-inline-size: ${size}; overflow-wrap: anywhere;`;
}

/** @param {unknown} words @param {string} [style] @param {Run} [run] @param {boolean} [title] */
export function measureStyle(words, style = '', run = 'plain', title = false) {
  const css = measuredStyle(words, style, run, title);
  return css ? ` style="${css}"` : '';
}

/** @param {HTMLElement} node @param {string} words @param {string} [style] @param {Run} [run]
 * @param {boolean} [title] */
export function measureNode(node, words, style = '', run = 'plain', title = false) {
  const css = measuredStyle(words, style, run, title);
  if (css) node.setAttribute('style', css);
}

/** @param {string} scope */
export const readerType = (scope) => `${scope} { font-size: var(--agility-type-body); }
${scope} [data-live-empty] h1 { font-size: var(--agility-type-h1); }
${scope} [data-live-empty] h2 { font-size: var(--agility-type-h2); }
/* With browser zoom on top of enlarged text, leave space for words inside the page, grid and card.
   Only the reader's spacing and list indents contract. The text stays enlarged. */
@media (10em > width) {
  ${scope} { --ui-spacing: 1.25vw; }
  ${scope} :is(ul, ol) { padding-inline-start: 1em; }
}`;
