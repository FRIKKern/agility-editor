import { snapColumn, snapRow } from './snap.js';
import { snapshot } from './snapshot.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('./snapshot.js').Snapshot & { top?: number }} Grid */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {'compact' | 'wide'} FrameName */

export const BREAKPOINT_WIDTHS = Object.freeze([360, 768, 1024, 1280, 1440]);
const WIDE_MIN_WIDTH = 768;

/**
 * An explicit preview choice takes precedence over a saved frame choice, then the responsive default.
 * @param {number} width available width in CSS pixels
 * @param {{ pin?: FrameName | null, override?: FrameName | null }} [options]
 * @returns {FrameName}
 */
export function selectFrame(width, { pin, override } = {}) {
  return override ?? pin ?? (width < WIDE_MIN_WIDTH ? 'compact' : 'wide');
}

/**
 * A CSS Grid content box with `repeat(cols, minmax(0, 1fr))` columns and normalized rows (ROW-1).
 * Width, origin and gaps are resolved CSS pixels. Columns and row height are positive; gaps are nonnegative.
 * An implicit row can be placed at any index using the same minimum height and gap.
 * @param {{ width: number, cols: number, rowHeight: number, left?: number, top?: number,
 *   columnGap?: number, rowGap?: number }} box
 * @returns {Grid}
 */
export function gridSnapshot({ width, cols, rowHeight, left = 0, top = 0, columnGap = 0, rowGap = 0 }) {
  const track = Math.max(0, width - (cols - 1) * columnGap) / cols;
  return { ...snapshot({ left, cols: Array(cols).fill(track), rows: [rowHeight], columnGap, rowGap }), top };
}

/**
 * Paint the area in CSS pixels on normalized rows. The exclusive end falls at the end of the previous track.
 * @param {Grid} grid
 * @param {Area} area valid 1-based CSS Grid lines
 * @returns {Rect}
 */
export function areaToRect(grid, [r0, c0, r1, c1]) {
  const x = grid.colStart[c0 - 1];
  return {
    x,
    y: (grid.top ?? 0) + (r0 - 1) * grid.pitch,
    width: grid.colEnd[c1 - 2] - x,
    height: (r1 - r0) * grid.pitch - grid.rg,
  };
}

/** @param {number[]} edges @param {number} pixel @param {number} first */
function nearestLine(edges, pixel, first) {
  for (let i = 1; i < edges.length; i++) {
    if (pixel <= (edges[i - 1] + edges[i]) / 2) return first + i - 1;
  }
  return first + edges.length - 1;
}

/**
 * Recover grid lines from the four edges of a CSS-pixel rectangle. With an area at gesture start, use the signed
 * edge displacements for SNAP-2 and ROW-2. Otherwise match absolute edges to the nearest painted grid edges.
 * Clamp to the columns and row 1, keeping at least one track on each axis. Implicit rows can extend below the grid.
 * @param {Grid} grid
 * @param {Rect} rect
 * @param {Area} [reference] area at the start of the gesture
 * @returns {Area}
 */
export function rectToArea(grid, rect, reference) {
  const right = rect.x + rect.width, bottom = rect.y + rect.height;
  const last = grid.colEnd.length + 1;
  let r0, c0, r1, c1;
  if (reference) {
    const home = areaToRect(grid, reference);
    r0 = snapRow(grid, reference[0], rect.y - home.y);
    c0 = snapColumn(grid, reference[1], rect.x - home.x, 1, last - 1);
    r1 = snapRow(grid, reference[2], bottom - (home.y + home.height));
    c1 = snapColumn(grid, reference[3], right - (home.x + home.width), 2, last);
    // A start edge can only shrink the span to one track when its opposite edge stays on the same line.
    if (r1 === reference[2]) r0 = Math.min(r0, r1 - 1);
    if (c1 === reference[3]) c0 = Math.min(c0, c1 - 1);
  } else {
    const top = grid.top ?? 0;
    r0 = 1 + Math.round((rect.y - top) / grid.pitch);
    c0 = nearestLine(grid.colStart, rect.x, 1);
    r1 = 1 + Math.round((bottom - top + grid.rg) / grid.pitch);
    c1 = nearestLine(grid.colEnd, right, 2);
  }
  r0 = Math.max(1, r0);
  return [r0, c0, Math.max(r0 + 1, r1), Math.max(c0 + 1, c1)];
}
