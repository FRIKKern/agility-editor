// Measure the least advance of any 81 painted graphemes, using grouped pair minima in the reader fonts.
// CSS ch follows the painted zero. Unmeasured scripts and shaping need browser verification.
import { DISPLAY_COUNT, displayAdvance, displayGroup, displayZero } from './reader-display.js';
import { bodyFloor } from './reader-body.js';
import { columnFloor } from './reader-floor.js';
import { preferredColumn } from './reader-columns.js';
import { FACE_COUNT, groupOf, kerned } from './reader-kern.js';
import { extraAdvance } from './reader-advances.js';

/** @typedef {import('./reader-columns.js').Face} Face */

// The neutral skin's editorial scale. These sizes belong to page content, independently of the
// controls around the canvas. The preview supplies 1% of its drawn width, including when it is
// capped by the editor. Published pages use the width of the browser.
export const NEUTRAL_TYPE = Object.freeze({
  body: 'clamp(1rem, 1.25 * var(--agility-vw, 1vw) + 0.4rem, 1.25rem)',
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
const glyphOf = (char) => {
  if (char === '\u2009') return 95;
  if (char === '\u200a') return 96;
  if (char === '\u202f') return 97;
  return char >= ' ' && char <= '~' ? apply(codeAt, char, [0]) - 32 : -1;
};

// Apply ch to the element that paints the words. Its computed font determines the
// advance of zero at the actual size and weight, including inherited and fluid sizes.
/** @typedef {'plain' | 'body' | 'inline' | 'eyebrow' | 'padded' | 'cell'} Run */
/** @param {number} width @param {Run} run @param {number} display @param {boolean} prose */
function column(width, run, display, prose) {
  // Keep extra rounding room for optical sizing and italics in narrow runs.
  const rounded = !prose && width < COLUMN - 0.5 ? floor(width - min(width, COLUMN - width) / 10) : width;
  const safe = min(rounded, display);
  // For unknown advances use the smallest historical positive measure, without changing the type.
  const fallback = run === 'eyebrow' ? '5em' : 'min(4ch, 5em)';
  const ch = run === 'eyebrow' ? safe : min(safe, COLUMN);
  const size = prose ? `var(--agility-column, ${ch}ch)` : safe ? ch + 'ch' : fallback;
  // A standalone heading or action is the grid cell. Only its border and padding sit
  // outside the text measure. Other padded elements measure the content box directly.
  if (run === 'cell') return `calc(${size} + 2 * var(--live-cell-padding) + 2px)`;
  // The eyebrow has 0.08em tracking on each transformed grapheme. Count only 5em
  // of the 6.4em between 81 letters. Never exceed the measured uppercase advances.
  if (run === 'eyebrow' && safe) return `calc(${size} + 5em)`;
  return size;
}

const invisible = (char) => char === '\u200b' || char === '\ufeff' || char === '\u200c' || char === '\u200d';

// The same size also constrains generated alt text without narrowing a successfully loaded image.
/** @param {unknown} words @param {Run} [run] */
function measureRun(words, run = 'plain') {
  if (typeof words !== 'string') return null;
  const text = run === 'eyebrow' ? apply(upper, words, []) : words;
  // Only the painted string can provide a fast negative check (ß expands to SS).
  if (text.length <= LIMIT) return null;
  const widths = new Widths(WINDOW * FACE_COUNT), totals = new Totals(FACE_COUNT);
  const display = new Widths(WINDOW * DISPLAY_COUNT), sums = new Totals(DISPLAY_COUNT);
  const normalized = new Widths(WINDOW);
  const body = run === 'body' ? new Widths(WINDOW * 2) : null;
  let desktop = 0, system = 0, regular = Boolean(body);
  let sum = 0, fits = true, zeroRisk = false;
  let bound = Infinity;
  let narrowest = Infinity, count = 0, space = false;
  const iterator = apply(iterate, apply(segment, clusters, [text]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    const { segment: char, index } = step.value;
    // Segment first, so an emoji joined by ZWJ remains one grapheme.
    if (invisible(char[0])) continue;
    const blank = among(' \t\n\r\f', char[0]);
    if (blank && space) continue;
    space = blank;
    const place = count++ % WINDOW, slot = place * FACE_COUNT;
    let after = index + char.length;
    while (invisible(text[after])) after++;
    const following = text[after], current = blank ? ' ' : char[0];
    const group = groupOf(following), glyph = glyphOf(current);
    // A paragraph paints in regular, so a narrower italic or bold face need not change its line breaks.
    if (body && regular) {
      const a = bodyFloor(glyph, group, false), b = bodyFloor(glyph, group, true);
      desktop += a - body[place];
      system += b - body[WINDOW + place];
      body[place] = a;
      body[WINDOW + place] = b;
      if (count >= WINDOW && min(desktop, system) <= 10000) regular = false;
    }
    if (fits) {
      const value = columnFloor(current, group, run === 'eyebrow');
      sum += value - normalized[place];
      normalized[place] = value;
      if (count >= WINDOW && sum <= 10000) fits = false;
    }
    // These spacing characters have a zero hmtx advance in some SF, Arial, Liberation or Noto Serif
    // instances. A narrower column alone cannot bound a run of them.
    if (glyph < 0 && among('˝‿⁀⁔꙾꜠꜡꭛', char[0])) zeroRisk = true;
    const extra = glyph < 0 ? extraAdvance(char) : 0;
    const row = displayGroup(current, following, group);
    for (let face = 0; face < DISPLAY_COUNT; face++) {
      const at = place * DISPLAY_COUNT + face, zero = displayZero(face);
      const advance = glyph < 0 ? floor((extra ?? 0) * zero / 1000) : displayAdvance(face, row, glyph);
      sums[face] += advance - display[at];
      display[at] = advance;
      if (count >= WINDOW) bound = min(bound, floor((sums[face] - 1) * 2 / zero) / 2);
    }
    // A zero-width window fixes the cap, but later graphemes can still require a font fallback.
    if (narrowest === 0) continue;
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
  // Stay strictly below the width needed to fit 81, with half-ch precision.
  const width = narrowest < 5000 ? 0 : floor((narrowest - 1) / 500) / 2;
  // Space-adjacent punctuation can lower the common fallback to 50ch. Each preferred column
  // still needs every window to clear its independent, face-normalized floor.
  const prose = (regular || fits && width >= COLUMN - 1) && among(text, ' ');
  const size = column(width, run, bound < 4 ? 0 : bound, prose);
  return { size, prose, fallback: zeroRisk && !width, hair: bound > 0 && bound < 4 && among(text, '\u200a') };
}

/** @param {unknown} words @param {Run} [run] */
export const measureWidth = (words, run = 'plain') => measureRun(words, run)?.size ?? '';

/** @param {unknown} words */
export const needsMeasure = (words) => measureWidth(words) !== '';

/** @param {unknown} words @param {string} [style] @param {Run} [run] @param {Face} [face] */
export function measuredStyle(words, style = '', run = 'plain', face = 'regular') {
  if (run === 'body' && typeof words === 'string' && words.includes('\n')) style += 'white-space: pre-line;';
  const measure = measureRun(words, run);
  if (!measure) return style;
  const { size, prose, hair, fallback } = measure;
  const family = fallback ? 'font-family: Noto Sans, Helvetica, sans-serif; ' : '';
  const box = run === 'inline' ? 'display: block; ' : run === 'padded' ? 'box-sizing: content-box; ' : '';
  const preferred = run === 'eyebrow' ? 'eyebrow' : face;
  // 81 SF Display Italic hair spaces span only 81 × 28 / 1285 ch. Keep the cell's chrome outside.
  const thin = run === 'cell' ? '1.5ch + 2 * var(--live-cell-padding) + 2px' : '1.5ch';
  const column = hair && run !== 'eyebrow' ? `inline-size: min(100%, ${thin}); `
    : prose ? preferredColumn(preferred) : '';
  return (style ? style + ' ' : '') + box + family + column + `max-inline-size: ${size}; overflow-wrap: anywhere;`;
}

/** @param {unknown} words @param {string} [style] @param {Run} [run] @param {Face} [face] */
export function measureStyle(words, style = '', run = 'plain', face = 'regular') {
  const css = measuredStyle(words, style, run, face);
  return css ? ` style="${css}"` : '';
}

/** @param {HTMLElement} node @param {string} words @param {string} [style] @param {Run} [run]
 * @param {Face} [face] */
export function measureNode(node, words, style = '', run = 'plain', face = 'regular') {
  const css = measuredStyle(words, style, run, face);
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
