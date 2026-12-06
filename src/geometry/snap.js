// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// snapColumn and snapRow, logic unchanged (FE:G4). Pure: they read only a snapshot's numbers.

/** @typedef {import('./snapshot.js').Snapshot} Snapshot */

/**
 * A grid line held by the pointer moves when the leading edge passes the middle of the next track, so the first
 * step takes half a track plus a gap. An outer track counts as its width less one gap, plus one pixel.
 * Lines are 1-based: line l is the left edge of track l; line n + 1 is the right edge of the grid.
 * @param {Snapshot} m
 * @param {number} line the line the pointer started on
 * @param {number} d the pointer's distance from `line`
 * @param {number} lo the lowest line it may reach
 * @param {number} hi the highest line it may reach
 * @returns {number}
 */
export function snapColumn(m, line, d, lo, hi) {
  const n = m.colStart.length;
  const at = (l) => (l <= n ? m.colStart[l - 1] : m.colEnd[n - 1] + m.cg);
  const half = (t) => t === 1 || t === n
    ? (m.colEnd[t - 1] - m.colStart[t - 1] - m.cg + 1) / 2
    : (m.colEnd[t - 1] - m.colStart[t - 1]) / 2;
  const p = at(line) + d;
  let l = line;
  while (l < hi && p >= at(l) + m.cg + half(l)) l++;
  while (l > lo && p <= at(l) - m.cg - half(l - 1)) l--;
  return l;
}

/**
 * The same rule for rows, on a uniform pitch, past half a row gap, also past the last row (FE:T0013, FE:T0014).
 * @param {Snapshot} m
 * @param {number} line
 * @param {number} d
 * @returns {number}
 */
export const snapRow = (m, line, d) =>
  line + Math.sign(d) * Math.max(0, Math.round((Math.abs(d) - m.rg / 2) / m.pitch));
