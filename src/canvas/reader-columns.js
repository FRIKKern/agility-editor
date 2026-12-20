// Preferred desktop measures for regular, strong, italic and uppercase runs. Shape the walk's path and
// return paragraphs with one separating space in HarfBuzz 14.3.1. Sum the x advances, divide by the number
// of input characters and by the advance of a standalone zero. Round 69 times that mean to the nearest 0.5ch.
// DejaVu 2.37, Liberation 2.1.5 and Noto core 20201225. SF uses wght 400, 600, 700 at opsz 17 and 28.
// Uppercase includes the existing 0.08em per letter and reserves 5em outside the ch term. The invitation
// stays out of calibration. The historical window limit still caps these preferences, even when too tight.
// No assumption about fallback glyphs, synthesized faces or the browser's choice of line breaks.
//
// Each row starts with the advance of zero in em. Static faces map both 600 and 700 to bold. The two
// SF optical instances use distinct zero widths at each weight. Unrecognized fonts keep the window limit.
const rows = [
  // zero, regular, semibold, bold, italic, eyebrow
  [0.63623, 52.5, 0, 0, 52.5, 0], // DejaVu Sans
  [0.6958, 0, 54.5, 54.5, 0, 65.5],
  [0.55615, 52.5, 56.5, 56.5, 52.5, 74], // Liberation Sans, Arial, Helvetica
  [0.5, 53, 56.5, 56.5, 53, 82.5], // Liberation Serif
  [0.572, 54, 58, 58, 0, 68.5], // Noto Sans
  [0.551, 0, 0, 0, 53, 0],
  [0.559, 56, 60, 60, 54.5, 75], // Noto Serif
  [0.63574, 53, 0, 0, 53, 0], // Verdana
  [0.71094, 0, 53, 53, 0, 65],
  [0.62988, 49.5, 0, 0, 49.5, 0], // SF Text
  [0.6665, 0, 48.5, 0, 0, 61.5],
  [0.68457, 0, 0, 48.5, 0, 0],
  [0.60645, 44, 0, 0, 0, 0], // SF Display
  [0.63916, 0, 44.5, 0, 0, 58],
  [0.65576, 0, 0, 44.5, 0, 0],
  [0.62744, 0, 0, 0, 44, 0],
];

/** @typedef {'regular' | 'semibold' | 'bold' | 'italic' | 'eyebrow'} Face */
const styles = /** @type {const} */ (['regular', 'semibold', 'bold', 'italic', 'eyebrow']);
const index = Object.fromEntries(styles.map((style, i) => [style, i + 1]));

// Resolve ch on the text itself. Padded controls keep their intrinsic width and only the hard limit.
// A standalone grid cell includes its padding and border. The browser still applies max-inline-size.
function rule(style, cell) {
  const cases = rows.flatMap(row => {
    const ch = row[index[style]];
    if (!ch) return [];
    const extra = cell ? ' + 2 * var(--live-cell-padding) + 2px' : style === 'eyebrow' ? ' + 5em' : '';
    const tolerance = row[0] === 0.63623 || row[0] === 0.63574 ? 0.00024 : 0.001;
    return [`style(abs(1ch - ${row[0]}em) < ${tolerance}em): min(100%, ${ch}ch${extra})`];
  });
  return `inline-size: if(${cases.join('; ')}; else: auto); `;
}

const normal = Object.fromEntries(styles.map(style => [style, rule(style, false)]));
const cells = Object.fromEntries(styles.map(style => [style, rule(style, true)]));

/** @param {Face} style @param {boolean} cell */
export const preferredColumn = (style, cell) => (cell ? cells : normal)[style];
