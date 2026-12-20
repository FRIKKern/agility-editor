// Measure the least advance of any 81 painted graphemes, using grouped pair minima in the reader fonts.
// CSS ch follows the painted zero. Unmeasured scripts and shaping need browser verification.
import { columnFloor } from './reader-floor.js';
import { preferredColumn } from './reader-columns.js';
import { FACE_COUNT, kerned } from './reader-kern.js';
import { extraAdvance } from './reader-advances.js';

/** @typedef {import('./reader-columns.js').Face} Face */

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

// SF Display Italic at opsz 28 has a smaller advance for several pairs than the grouped Chrome
// probes. Bound that additional instance directly in hmtx units, with the zero at 1285 units.
const displayItalic = new Widths([
  492, 550, 821, 1231, 1238, 1702, 1371, 480, 660, 660, 820, 1238, 522, 830,
  522, 660, 1285, 913, 1192, 1220, 1233, 1192, 1232, 1081, 1243, 1231, 522, 522,
  1238, 1238, 1238, 964, 1794, 1291, 1300, 1402, 1413, 1134, 1084, 1454, 1436, 464,
  1026, 1259, 1078, 1706, 1434, 1518, 1224, 1518, 1270, 1227, 1211, 1430, 1293, 1896,
  1304, 1256, 1263, 660, 660, 660, 820, 1024, 1024, 1018, 1139, 1031, 1151, 1062,
  615, 1140, 1110, 424, 416, 961, 424, 1638, 1094, 1096, 1137, 1139, 698, 948,
  617, 1093, 974, 1450, 959, 976, 972, 660, 660, 660, 1238, 324, 28, 324,
]);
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
  const display = new Widths(WINDOW), normalized = new Widths(WINDOW);
  let sum = 0, fits = true, zeroRisk = false;
  let total = 0, least = Infinity;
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
    const group = groupOf(text[after]), glyph = glyphOf(blank ? ' ' : char[0]);
    if (fits) {
      const value = columnFloor(blank ? ' ' : char[0], group, run === 'eyebrow');
      sum += value - normalized[place];
      normalized[place] = value;
      if (count >= WINDOW && sum <= 10000) fits = false;
    }
    // These spacing characters have a zero hmtx advance in some SF, Arial, Liberation or Noto Serif
    // instances. A narrower column alone cannot bound a run of them.
    if (glyph < 0 && among('˝‿⁀⁔꙾꜠꜡꭛', char[0])) zeroRisk = true;
    const extra = glyph < 0 ? extraAdvance(char) : 0;
    const advance = glyph < 0 ? floor((extra ?? 0) * 1285 / 1000) : displayItalic[glyph];
    total += advance - display[place];
    display[place] = advance;
    if (count >= WINDOW) least = min(least, total);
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
  const bound = floor((least - 1) * 2 / 1285) / 2;
  const width = narrowest < 5000 ? 0 : floor((narrowest - 1) / 500) / 2;
  // Space-adjacent punctuation can lower the common fallback to 50ch. Each preferred column
  // still needs every window to clear its independent, face-normalized floor.
  const prose = fits && width >= COLUMN - 1 && among(text, ' ');
  const size = column(width, run, bound < 4 ? 0 : bound, prose);
  return { size, prose, fallback: zeroRisk && !width, hair: bound > 0 && bound < 4 && among(text, '\u200a') };
}

/** @param {unknown} words @param {Run} [run] */
export const measureWidth = (words, run = 'plain') => measureRun(words, run)?.size ?? '';

/** @param {unknown} words */
export const needsMeasure = (words) => measureWidth(words) !== '';

/** @param {unknown} words @param {string} [style] @param {Run} [run] @param {Face} [face] */
export function measuredStyle(words, style = '', run = 'plain', face = 'regular') {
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
