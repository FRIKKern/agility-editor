// The width under which an article's row of three stands one column below the other: the page then shows its Compact
// layout, so no column that is read gets narrower than 200 px, and none of numbers than 120. One number, worked out
// from the page's own measures each time and never stored; the editor, readers and Check page all ask here (0013).
import { LEAST_PX, NUMBERS_PX } from '../ops/side-by-side.js';
import { SITE_BREAKPOINT } from './breakpoints.js';
import { add, downwards, ownAt, placedBlocks } from './placed-blocks.js';

/** @typedef {import('../model/types.js').Section} Section */

const COLS = 24, REM = 16;
// What three equal columns get. One the author made narrower keeps its share wherever such a row would stand.
const EQUAL = 6;
// A page's side padding and its canvas's, then a block's own, on both sides (page-css.js, dev-live-page.mjs).
const PAGE_PX = 2 * (12 + 8), BLOCK_PX = 2 * 12;
const gapOf = (/** @type {unknown} */ token) => token === 'token:gap.s' ? 8 : token === 'token:gap.l' ? 24 : 16;
/** What a picture gets at most in the Compact layout of such a page, about its width in the Wide one. */
const CONTENT_PX = 600;
/** The canvas that holds it, and the room between the canvas's own edges, in rem. */
export const NARROW_PAGE = (CONTENT_PX + BLOCK_PX + 16) / REM, NARROW_ROOM = (CONTENT_PX + BLOCK_PX) / REM;

/** A row of columns, each its first and last grid line.
 * @typedef {{ columns: [number, number][], number: boolean }} Row */

/** Puts [left, right] among a row's columns: what it lies over is one column with it. @param {Row} row
 * @param {number} left @param {number} right */
function widen(row, left, right) {
  /** @type {[number, number][]} */ const columns = [];
  for (let i = 0; i < row.columns.length; i++) {
    const column = row.columns[i];
    if (column[1] <= left || right <= column[0]) { add(columns, column); continue; }
    if (column[0] < left) left = column[0];
    if (column[1] > right) right = column[1];
  }
  add(columns, [left, right]);
  row.columns = columns;
}
/** Whether every column of `a` lies inside one of `b`, and no two in the same. @param {Row} a @param {Row} b */
function inside(a, b) {
  for (let i = 0, used = Object.create(null); i < a.columns.length; i++) {
    let at = -1;
    for (let k = 0; k < b.columns.length; k++) {
      if (b.columns[k][0] <= a.columns[i][0] && a.columns[i][1] <= b.columns[k][1]) at = k;
    }
    if (at < 0 || used[at]) return false;
    used[at] = true;
  }
  return true;
}

/** The rows of columns on the page, each as a whole: a line of blocks that goes on in the columns of the line above it
 * is the same row, also where a column is shorter or has no picture. So a row of four never counts as one of three.
 * @param {readonly import('./placed-blocks.js').Placed[]} placed @returns {Row[]} */
function rowsOf(placed) {
  const order = downwards(placed);
  /** @type {Row[]} */ const lines = [], /** @type {Row[]} */ rows = [];
  for (let i = 0, end = 0; i < order.length; i++) {
    const { area, number } = order[i];
    if (!lines.length || area[0] >= end) add(lines, { columns: [], number: true });
    const line = lines[lines.length - 1];
    widen(line, area[1], area[3]);
    if (!number) line.number = false;
    if (area[2] > end) end = area[2];
  }
  for (let i = 0, last = -1; i < lines.length; i++) {
    const line = lines[i], row = rows[rows.length - 1];
    if (line.columns.length < 2) continue;
    if (row && last === i - 1 && (inside(line, row) || inside(row, line))) {
      for (let k = 0; k < line.columns.length; k++) widen(row, line.columns[k][0], line.columns[k][1]);
      if (!line.number) row.number = false;
    } else add(rows, line);
    last = i;
  }
  return rows;
}

/** In rem, so larger text gets it sooner; 0 for a page with no such limit: one without the article look, without a row
 * of three, or whose columns are wide enough wherever Wide shows. A row of four or more
 * asks for none and lifts none. Three uneven columns go over where three equal ones do, never sooner: a wide window
 * keeps what the author made.
 * @param {Section | null | undefined} section */
export function columnLimit(section) {
  if (ownAt(section, 'layout', 'article') !== true) return 0;
  const wide = ownAt(section, 'layout', 'frames', 'wide');
  if (ownAt(wide, 'cols') !== COLS) return 0;
  const placed = placedBlocks(section, ownAt(wide, 'places')), gap = gapOf(ownAt(section, 'layout', 'grid', 'gap'));
  const inset = ownAt(section, 'variant') === 'inset' ? 2 * 24 : 0;
  let px = 0;
  for (let r = 0, rows = rowsOf(placed); r < rows.length; r++) {
    const { columns, number } = rows[r];
    if (columns.length !== 3) continue;
    let span = COLS;
    for (let i = 0; i < 3; i++) if (columns[i][1] - columns[i][0] < span) span = columns[i][1] - columns[i][0];
    if (span < EQUAL) span = EQUAL;
    const least = number ? NUMBERS_PX : LEAST_PX;
    const own = (least + BLOCK_PX - (span - 1) * gap) * COLS / span + (COLS - 1) * gap + PAGE_PX + inset;
    if (own > px) px = own;
  }
  return px > SITE_BREAKPOINT.px ? px / REM : 0;
}

/** The narrowest page at 16 px text that shows Wide, in px. @param {Section | null | undefined} section */
export const wideFrom = (section) => Math.max(SITE_BREAKPOINT.px, columnLimit(section) * REM);
