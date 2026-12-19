import { extraAdvance } from './reader-advances.js';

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

// Minimum advance in 1/1000 ch including negative kerning with the following glyph.
// For each glyph a, round down the minimum of width(a) and width(ab) - width(b) over the
// following characters b in each class. Measured against CSS ch in system UI, Verdana,
// Arial and DejaVu Sans, 16 and 32 px, regular and semibold. Keeping common word interiors
// separate avoids charging every letter for the tightest punctuation or capital pair.
// Rows run from U+0020 through U+007E, followed by U+2009, U+200A and U+202F.
const BEFORE_SLIM = new Widths([
  332, 460, 638, 957, 957, 1353, 1061, 343, 552, 552, 681, 937, 302, 598, 302, 452,
  968, 705, 915, 953, 979, 943, 973, 860, 982, 973, 375, 375, 957, 957, 957, 782,
  1355, 992, 992, 1017, 1081, 891, 854, 1105, 1125, 391, 715, 970, 808, 1314, 1110, 1143,
  948, 1143, 992, 965, 793, 1099, 980, 1415, 995, 890, 973, 499, 452, 499, 843, 877,
  598, 836, 929, 819, 929, 857, 467, 921, 897, 360, 359, 821, 357, 1338, 889, 885,
  923, 923, 528, 778, 499, 889, 817, 1198, 793, 822, 784, 552, 376, 552, 957, 170,
  70, 170,
]);
const BEFORE_LOWER = new Widths([
  332, 460, 638, 957, 957, 1353, 1022, 343, 552, 552, 681, 928, 254, 598, 254, 452,
  953, 705, 911, 948, 965, 943, 973, 795, 979, 963, 375, 375, 957, 906, 916, 782,
  1335, 930, 988, 1017, 1066, 891, 812, 1100, 1125, 367, 715, 913, 747, 1314, 1110, 1128,
  900, 1128, 967, 957, 756, 1087, 940, 1379, 976, 860, 957, 499, 375, 499, 843, 763,
  598, 806, 875, 819, 929, 825, 441, 921, 864, 360, 359, 780, 357, 1309, 856, 837,
  868, 923, 488, 776, 493, 889, 785, 1167, 762, 790, 760, 552, 376, 528, 957, 170,
  70, 170,
]);
const BEFORE_ANY = new Widths([
  332, 460, 524, 938, 957, 1353, 939, 246, 552, 552, 480, 844, 222, 588, 222, 390,
  891, 666, 901, 897, 936, 887, 899, 617, 905, 899, 254, 254, 957, 821, 829, 689,
  1318, 899, 963, 1001, 1010, 881, 673, 1077, 1125, 367, 699, 844, 661, 1314, 1110, 1072,
  718, 1072, 951, 935, 746, 1035, 852, 1308, 945, 745, 918, 499, 360, 499, 747, 717,
  598, 639, 732, 735, 924, 648, 441, 821, 700, 320, 318, 684, 357, 1136, 680, 694,
  725, 821, 392, 570, 453, 712, 623, 1039, 583, 629, 590, 552, 376, 528, 957, 170,
  15, 140,
]);
const advance = (grapheme, next) => {
  const char = grapheme[0];
  const table = next && among(' fijlrt\u2009\u200a\u202f', next) ? BEFORE_SLIM
    : next >= 'a' && next <= 'z' ? BEFORE_LOWER : BEFORE_ANY;
  if (char === '\u2009') return table[95];
  if (char === '\u200a') return table[96];
  if (char === '\u202f') return table[97];
  return char >= ' ' && char <= '~' ? table[apply(codeAt, char, [0]) - 32] : extraAdvance(grapheme);
};

// A strong child uses heavier letters than its parent's ch. A padded border box spends about
// two characters on its inset. Keep the narrow correction intact even for those boxes.
/** @typedef {'plain' | 'eyebrow' | 'strong' | 'padded' | 'bold' | 'cell' | 'cell-bold'} Run */
/** @param {number} width @param {Run} run @returns {string} */
function column(width, run) {
  // A standalone heading or action is itself the grid cell. Its border and padding surround the text.
  if (run === 'cell' || run === 'cell-bold') {
    const measure = column(width, run === 'cell-bold' ? 'bold' : 'plain');
    return `calc(${measure} + 2 * var(--live-cell-padding) + 2px)`;
  }
  if (width === 0) return '5em';
  if (run === 'eyebrow') return `calc(${min(width, 61)}ch + 5em)`;
  const size = min(width, COLUMN);
  // Leave up to 10% extra room for optical sizing and italics in narrow runs.
  // Taper the allowance as we approach a full reading column.
  if (width < COLUMN - 0.5) return floor(width - min(width, COLUMN - width) / 10) + 'ch';
  if (run === 'padded') return size + 2 + 'ch';
  if (run === 'strong') return COLUMN + 5 + 'ch';
  if (run === 'bold') return `clamp(${size}ch, 30em, ${COLUMN + 3}ch)`;
  return size + 'ch';
}

// The same size also constrains generated alt text without narrowing a successfully loaded image.
/** @param {unknown} words @param {Run} [run] */
export function measureRun(words, run = 'plain') {
  if (typeof words !== 'string' || words.length <= LIMIT) return null;
  const text = run === 'eyebrow' ? apply(upper, words, []) : words;
  const widths = new Widths(WINDOW);
  let total = 0, narrowest = Infinity, count = 0, space = false;
  const iterator = apply(iterate, apply(segment, clusters, [text]), []);
  for (let step = apply(nextSegment, iterator, []); !step.done; step = apply(nextSegment, iterator, [])) {
    const { segment: char, index } = step.value;
    const blank = among(' \t\n\r\f', char[0]);
    if (blank && space) continue;
    space = blank;
    const at = count++ % WINDOW;
    total -= widths[at];
    widths[at] = advance(blank ? ' ' : char, text[index + char.length]);
    total += widths[at];
    if (count >= WINDOW && total < narrowest) narrowest = total;
  }
  if (count <= LIMIT) return null;
  // Stay strictly below the width needed to fit 81. For a window below 5ch,
  // give the glyphs space using tracking instead of collapsing the column. Eyebrows
  // already have 0.08em tracking. Preserve their authored spacing.
  const tracked = narrowest < 5000;
  const size = column(tracked ? 0 : floor((narrowest - 1) / 500) / 2, run);
  return { size, spacing: tracked && run !== 'eyebrow' ? '0.125em' : '' };
}

// Preserve the width-only API for callers that do not need the full run style.
/** @param {unknown} words @param {Run} [run] */
export const measureWidth = (words, run = 'plain') => measureRun(words, run)?.size ?? '';

/** @param {unknown} words */
export const needsMeasure = (words) => measureWidth(words) !== '';

/** @param {unknown} words @param {string} [style] @param {Run} [run] */
export function measuredStyle(words, style = '', run = 'plain') {
  const measure = measureRun(words, run);
  if (!measure) return style;
  const { size, spacing } = measure;
  const track = spacing ? `letter-spacing: ${spacing}; ` : '';
  return (style ? style + ' ' : '') + track + `max-inline-size: ${size}; overflow-wrap: anywhere;`;
}

/** @param {unknown} words @param {string} [style] @param {Run} [run] */
export function measureStyle(words, style = '', run = 'plain') {
  const css = measuredStyle(words, style, run);
  return css ? ` style="${css}"` : '';
}

/** @param {HTMLElement} node @param {string} words @param {string} [style] @param {Run} [run] */
export function measureNode(node, words, style = '', run = 'plain') {
  const css = measuredStyle(words, style, run);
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
