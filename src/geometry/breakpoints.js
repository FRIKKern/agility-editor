import { snapColumn, snapRow } from './snap.js';

// Options, boxes, grids, areas and rects are read as own data: no getter or Array.prototype member runs, a prototype
// never supplies a field, a list length is read once and must be one, and a hostile proxy is bad input whose own
// error never escapes. Bad input to the grid functions is refused with a RangeError.

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('./snapshot.js').Snapshot & { top?: number }} Grid */
/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */
/** @typedef {'compact' | 'wide'} FrameName */

export const BREAKPOINT_WIDTHS = Object.freeze([360, 768, 1024, 1280, 1440]);
// The reader measures the page in body em. The fixed fallback assumes 16px text.
const WIDE_EM = 48;
export const SITE_BREAKPOINT = Object.freeze({ em: WIDE_EM, px: WIDE_EM * 16 });

/** Puts `value` at `index` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @template T @param {T[]} list @param {number} index @param {T} value */
function put(list, index, value) {
  Object.defineProperty(list, index,
    Object.assign(Object.create(null), { value, writable: true, enumerable: true, configurable: true }));
}

/** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = Object.getOwnPropertyDescriptor(value, key);
    if (entry === undefined || !Object.hasOwn(entry, 'value')) return undefined;
    return !enumerable || entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** The own finite number at `key`; `fallback` when the key holds no own value or null; else NaN.
 * @param {unknown} value @param {string} key @param {number} fallback */
function num(value, key, fallback) {
  const n = own(value, key);
  if (n === undefined || n === null) return fallback;
  return typeof n === 'number' && Number.isFinite(n) ? n : NaN;
}

/** A list's own length, read once, when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
function lengthOf(list) {
  let isList = false;
  try {
    isList = Array.isArray(list);
  } catch {
    return -1;
  }
  const length = isList ? own(list, 'length', false) : -1;
  return Number.isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** A copy of a list of own finite numbers with no holes, or undefined. Holes are found from the list's own keys, so a
 * long sparse list is not walked hole by hole. @param {unknown} list @returns {number[] | undefined} */
function numbers(list) {
  const length = lengthOf(list);
  if (length < 0) return undefined;
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = Reflect.ownKeys(/** @type {object} */ (list));
  } catch {
    return undefined;
  }
  let count = 0;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const index = typeof key === 'string' ? Number(key) : -1;
    if (Number.isSafeInteger(index) && index >= 0 && index < length && String(index) === key) count += 1;
  }
  if (count !== length) return undefined;
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < length; i += 1) {
    const n = own(list, i);
    if (typeof n !== 'number' || !Number.isFinite(n)) return undefined;
    put(out, i, n);
  }
  return out;
}

/** @param {string} what @returns {never} */
const refuse = (what) => {
  throw new RangeError(`expected ${what}`);
};

/** @param {unknown} value @returns {FrameName | undefined} */
const frameName = (value) => value === 'compact' || value === 'wide' ? value : undefined;

/**
 * An explicit preview choice takes precedence over a saved frame choice, then the responsive default. A choice counts
 * only when it is an own 'compact' or 'wide'; a width that is not a number is unknown and gets the wide default.
 * @param {number} width available width in CSS pixels
 * @param {{ pin?: FrameName | null, override?: FrameName | null }} [options]
 * @returns {FrameName}
 */
export function selectFrame(width, options) {
  const choice = frameName(own(options, 'override')) ?? frameName(own(options, 'pin'));
  if (choice !== undefined) return choice;
  return typeof width === 'number' && width < SITE_BREAKPOINT.px ? 'compact' : 'wide';
}

/**
 * A CSS Grid content box with `repeat(cols, minmax(0, 1fr))` columns and normalized rows (ROW-1).
 * Width, origin and gaps are resolved CSS pixels. Columns and row height are positive; gaps are nonnegative.
 * An implicit row can be placed at any index using the same minimum height and gap.
 * @param {{ width: number, cols: number, rowHeight: number, left?: number, top?: number,
 *   columnGap?: number, rowGap?: number }} box
 * @returns {Grid}
 */
export function gridSnapshot(box) {
  const width = num(box, 'width', NaN), cols = num(box, 'cols', NaN), rowHeight = num(box, 'rowHeight', NaN);
  const left = num(box, 'left', 0), top = num(box, 'top', 0);
  const columnGap = num(box, 'columnGap', 0), rowGap = num(box, 'rowGap', 0);
  if (!Number.isFinite(width) || !Number.isSafeInteger(cols) || cols < 1 || cols > 0xffffffff || !(rowHeight > 0) ||
    !Number.isFinite(left) || !Number.isFinite(top) || !(columnGap >= 0) || !(rowGap >= 0)) {
    refuse('a finite width and origin, a whole column count from 1, a positive row height and nonnegative gaps');
  }
  const track = Math.max(0, width - (cols - 1) * columnGap) / cols;
  const cg = columnGap || 0, rg = rowGap || 0, pitch = rowHeight + rg;
  /** @type {number[]} */ const tracks = [], colStart = [], colEnd = [], rows = [];
  let x = left;
  for (let i = 0; i < cols; i += 1) {
    put(tracks, i, track);
    put(colStart, i, x);
    put(colEnd, i, x + track);
    x += track + cg;
  }
  put(rows, 0, rowHeight);
  if (!Number.isFinite(track) || !Number.isFinite(x) || !Number.isFinite(pitch)) {
    refuse('a grid inside the coordinate range');
  }
  return { cols: tracks, rows, cg, rg, colStart, colEnd, rowMin: rowHeight, pitch, top };
}

/** A copy of the grid's own edges, gaps, pitch and top (0 when it has none), or a RangeError. One list given as both
 * edges is read once, so a proxy cannot answer differently for each. @param {unknown} grid */
function gridOf(grid) {
  const starts = own(grid, 'colStart'), ends = own(grid, 'colEnd');
  const colStart = numbers(starts), colEnd = ends === starts ? colStart : numbers(ends);
  const cg = num(grid, 'cg', NaN), rg = num(grid, 'rg', NaN), pitch = num(grid, 'pitch', NaN);
  const top = num(grid, 'top', 0);
  if (colStart === undefined || colEnd === undefined || colStart.length < 1 || colEnd.length !== colStart.length ||
    !(cg >= 0) || !(rg >= 0) || !(pitch > 0) || !Number.isFinite(top)) {
    refuse('a grid with own finite edges, gaps, a positive pitch and a finite top');
  }
  return { colStart, colEnd, cg, rg, pitch, top };
}

/** A copy of `value` when it is an area: four own whole lines from 1, top before bottom, left before right, ending
 * by the last of `n` columns; else a RangeError. @param {unknown} value @param {number} n @returns {Area} */
function areaOf(value, n) {
  if (lengthOf(value) === 4) {
    /** @type {number[]} */ const area = [];
    for (let i = 0; i < 4; i += 1) {
      const line = own(value, i);
      if (!Number.isSafeInteger(line) || line < 1) break;
      put(area, i, line);
    }
    if (area.length === 4 && area[0] < area[2] && area[1] < area[3] && area[3] <= n + 1) {
      return /** @type {Area} */ (area);
    }
  }
  return refuse('an area of four own whole lines inside the grid');
}

/**
 * Paint the area in CSS pixels on normalized rows. The exclusive end falls at the end of the previous track.
 * @param {Grid} grid
 * @param {Area} area valid 1-based CSS Grid lines
 * @returns {Rect}
 */
export function areaToRect(grid, area) {
  const m = gridOf(grid);
  const a = areaOf(area, m.colStart.length);
  const x = m.colStart[a[1] - 1];
  const y = m.top + (a[0] - 1) * m.pitch;
  const width = m.colEnd[a[3] - 2] - x, height = (a[2] - a[0]) * m.pitch - m.rg;
  if (!Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(x + width) ||
    !Number.isFinite(y + height)) {
    refuse('a rect inside the coordinate range');
  }
  return { x, y, width, height };
}

/** @param {number[]} edges @param {number} pixel @param {number} first */
function nearestLine(edges, pixel, first) {
  for (let i = 1; i < edges.length; i += 1) {
    if (pixel <= (edges[i - 1] + edges[i]) / 2) return first + i - 1;
  }
  return first + edges.length - 1;
}

/**
 * Recover grid lines from the four edges of a CSS-pixel rectangle. With an area at gesture start, use the signed
 * edge displacements for SNAP-2 and ROW-2. Otherwise match absolute edges to the nearest painted grid edges.
 * Clamp to the columns and row 1, keeping at least one track on each axis. Implicit rows can extend below the grid.
 * A line past the safe integer range is refused.
 * @param {Grid} grid
 * @param {Rect} rect
 * @param {Area} [reference] area at the start of the gesture
 * @returns {Area}
 */
export function rectToArea(grid, rect, reference) {
  const m = gridOf(grid);
  const x = num(rect, 'x', NaN), y = num(rect, 'y', NaN);
  const right = x + num(rect, 'width', NaN), bottom = y + num(rect, 'height', NaN);
  if (!Number.isFinite(right) || !Number.isFinite(bottom)) refuse('a rect of four own finite numbers');
  const last = m.colEnd.length + 1;
  const snap = /** @type {Grid} */ (m);
  let r0, c0, r1, c1;
  if (reference !== undefined && reference !== null) {
    const start = areaOf(reference, m.colStart.length);
    const home = areaToRect(snap, start);
    r0 = snapRow(snap, start[0], y - home.y);
    c0 = snapColumn(snap, start[1], x - home.x, 1, last - 1);
    r1 = snapRow(snap, start[2], bottom - (home.y + home.height));
    c1 = snapColumn(snap, start[3], right - (home.x + home.width), 2, last);
    // A start edge can only shrink the span to one track when its opposite edge stays on the same line.
    if (r1 === start[2]) r0 = Math.min(r0, r1 - 1);
    if (c1 === start[3]) c0 = Math.min(c0, c1 - 1);
  } else {
    r0 = 1 + Math.round((y - m.top) / m.pitch);
    c0 = nearestLine(m.colStart, x, 1);
    r1 = 1 + Math.round((bottom - m.top + m.rg) / m.pitch);
    c1 = nearestLine(m.colEnd, right, 2);
  }
  r0 = Math.max(1, r0);
  r1 = Math.max(r0 + 1, r1);
  if (!Number.isSafeInteger(r0) || !Number.isSafeInteger(r1)) refuse('area lines inside the safe integer range');
  return [r0, c0, r1, Math.max(c0 + 1, c1)];
}
