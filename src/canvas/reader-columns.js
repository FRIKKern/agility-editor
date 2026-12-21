// Preferred desktop measures for regular, strong, italic and uppercase runs. Shape the walk's path and
// return paragraphs with one separating space in HarfBuzz 14.3.1. Sum the x advances, divide by the number
// of input characters and by the advance of a standalone zero. Round 69 times that mean to the nearest 0.5ch.
// DejaVu 2.37, Liberation 2.1.5 and Noto core 20201225. SF uses wght 400, 600, 700 at opsz 17 and 28.
// Uppercase includes the existing 0.08em per letter and reserves 5em outside the ch term. The invitation
// stays out of calibration. Only use these widths when every 81-grapheme window clears the normalized floor.
// No assumption about fallback glyphs, synthesized faces or the browser's choice of line breaks.
//
// Each row starts with the advance of zero in em. Static faces map both 600 and 700 to bold. The two
// SF optical instances use distinct zero widths at each weight. Unrecognized faces use a conservative default.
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

// Match the zero on the element painting the text. Each disjoint interval adds one delta to the fallback.
// CSS sign converts the difference of two lengths to a number. Keep the two adjacent regular zeros apart.
function rule(style, faces = rows) {
  const fallback = style === 'eyebrow' ? 61 : 51;
  const cases = faces.flatMap(row => {
    // Strong can resolve to either 600 or 700. SF has a different zero for each weight.
    const ch = row[index[style]] || (style === 'semibold' ? row[index.bold] : 0);
    if (!ch) return [];
    const tolerance = row[0] === 0.63623 || row[0] === 0.63574 ? 0.00024 : 0.001;
    return [` + ${ch - fallback}ch * max(0, sign(${tolerance}em - abs(1ch - ${row[0]}em)))`];
  });
  return `--agility-column: calc(${fallback}ch${cases.join('')}); `;
}

const columns = Object.fromEntries(styles.map(style => [style, rule(style)]));

// Iowan Old Style Bold uppercase averages 1.0593ch before tracking in the article typeface.
const articleEyebrow = rule('eyebrow', [...rows, [0.59424, 0, 0, 0, 0, 74]]);

/** @param {Face} style */
export const preferredColumn = (style, article = false) =>
  article && style === 'eyebrow' ? articleEyebrow : columns[style];
