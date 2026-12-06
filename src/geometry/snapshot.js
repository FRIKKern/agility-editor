// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// measure() as a pure function: the caller reads the grid (its left edge, track sizes and gaps) and passes the
// numbers; no DOM here. Frames come from the section later; here a snapshot is just numbers.

/**
 * @typedef {object} Snapshot
 * @property {number[]} cols column track widths
 * @property {number[]} rows row track heights
 * @property {number} cg column gap
 * @property {number} rg row gap
 * @property {number[]} colStart each column's left edge
 * @property {number[]} colEnd each column's right edge
 * @property {number} rowMin the smallest row height
 * @property {number} pitch one row step: the smallest row plus the row gap
 */

/**
 * @param {{ left: number, cols: number[], rows: number[], columnGap?: number, rowGap?: number }} grid
 * @returns {Snapshot}
 */
export function snapshot({ left, cols, rows, columnGap, rowGap }) {
  const cg = columnGap || 0;
  const rg = rowGap || 0;
  const colStart = [];
  let x = left;
  for (const w of cols) {
    colStart.push(x);
    x += w + cg;
  }
  const colEnd = cols.map((w, i) => colStart[i] + w);
  const rowMin = Math.min(...rows);
  return { cols, rows, cg, rg, colStart, colEnd, rowMin, pitch: rowMin + rg };
}
