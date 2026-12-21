// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// measure() as a pure function: the caller reads the grid (its left edge, track sizes and gaps) and passes the
// numbers; no DOM here. Frames come from the section later; here a snapshot is just numbers.
// The grid and its track lists are read as own data through one reader per call (snapshot-read.js): no getter, trap
// or prototype supplies a field or a track, each field and list length is described once (one list given as both cols
// and rows is read once), a list with a hole or an item that is no finite number of at least 0 has no tracks, a
// callable is never read, and a hostile proxy reads as no grid instead of throwing. A grid or list too big for the
// call's budget reads as no grid too, through a stop only that call sees.
// Edges that overflow to Infinity give no columns, and a row step that is not above 0 and finite is Infinity.

import { charge, fieldsOf, put, reader, tracksOf, within } from './snapshot-read.js';

// Taken once at load, so a page that replaces one later cannot change what is measured.
const isFinite = Number.isFinite;
// In the order the grid has always been read: a trap that runs on one field sees the same reads before it.
const GRID_KEYS = ['left', 'columnGap', 'rowGap', 'cols', 'rows'];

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

/** A finite number, or 0. @param {unknown} value */
const finite = (value) => typeof value === 'number' && isFinite(value) ? value : 0;

/** A finite number above 0, or 0: a gap is never negative. @param {unknown} value */
const gap = (value) => typeof value === 'number' && isFinite(value) && value > 0 ? value : 0;

/**
 * @param {{ left: number, cols: number[], rows: number[], columnGap?: number, rowGap?: number }} grid
 * @returns {Snapshot}
 */
export function snapshot(grid) {
  const reads = reader();
  return within(reads, () => measure(reads, grid), empty);
}

/** The snapshot of no grid, for a call that ran out of budget. @returns {Snapshot} */
const empty = () => ({ cols: [], rows: [], cg: 0, rg: 0, colStart: [], colEnd: [], rowMin: Infinity,
  pitch: Infinity });

/** @param {import('./snapshot-read.js').Reads} reads @param {unknown} grid @returns {Snapshot} */
function measure(reads, grid) {
  const fields = fieldsOf(reads, grid, GRID_KEYS);
  const left = finite(fields.left), cg = gap(fields.columnGap), rg = gap(fields.rowGap);
  // The same list as both is read once through the memo, so a trap cannot give the columns and the rows different
  // tracks; each gets a copy of its own.
  let cols = tracksOf(reads, fields.cols);
  const rows = tracksOf(reads, fields.rows);
  /** @type {number[]} */ let colStart = [];
  /** @type {number[]} */ let colEnd = [];
  let x = left;
  for (let i = 0; i < cols.length; i += 1) {
    charge(reads, 2, 2);
    // The gap is added only on the way to a next column: the space after the last one is never an edge.
    const w = cols[i], end = x + w, next = i + 1 < cols.length ? x + (w + cg) : end;
    if (!isFinite(end) || !isFinite(next)) {
      cols = [];
      colStart = [];
      colEnd = [];
      break;
    }
    put(colStart, i, x);
    put(colEnd, i, end);
    x = next;
  }
  let rowMin = Infinity;
  for (let i = 0; i < rows.length; i += 1) {
    charge(reads, 1, 2);
    if (rows[i] < rowMin) rowMin = rows[i];
  }
  const step = rowMin + rg;
  return { cols, rows, cg, rg, colStart, colEnd, rowMin, pitch: step > 0 && isFinite(step) ? step : Infinity };
}
