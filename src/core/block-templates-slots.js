// Where a block template's boxes go in one frame: the boxes already placed, the full-width rows unplaced blocks fall
// back to, and the first clean slot from the page's left edge. It works on block-templates.js's own copies of the
// caller's state and on compactSuggestion's fresh places, with built-ins taken at load: indexed loops, no spread or
// iterator of a list, and every key ours defines as plain data, so no planted prototype member decides a slot. The
// Set and TypeError block-templates.js uses are taken here, at load, too.
import { compactSuggestion } from '../geometry/compact-policy.js';
import { isPinned } from '../model/place.js';
import { OpRefused } from '../ops/place.js';
import { append, apply, hasOwn, isSafeInteger, keysOf, max, min, put, sort } from './block-templates-read.js';

/** @import { Area, Frame, Place, Section } from '../model/types.js' */
/** @typedef {{ rows: number, cols: number }} Size */
/** @typedef {{ row?: number, col?: number, maxRows?: number }} Bounds */

export const MAX_TRACKS = Number.MAX_SAFE_INTEGER - 1;
const SavedSet = Set, SavedTypeError = TypeError, construct = Reflect.construct;
const setAdd = SavedSet.prototype.add, setHas = SavedSet.prototype.has;

/** A Set of ours. @returns {Set<unknown>} */
export const newSet = () => construct(SavedSet, []);
/** @param {Set<unknown>} set @param {unknown} value */
export const has = (set, value) => apply(setHas, set, [value]);
/** @param {Set<unknown>} set @param {unknown} value */
export const add = (set, value) => { apply(setAdd, set, [value]); };
/** @param {string} message */
export const typeError = (message) => construct(SavedTypeError, [message]);

/** @param {readonly unknown[]} list @param {unknown} value */
export function includes(list, value) {
  for (let i = 0; i < list.length; i++) if (list[i] === value) return true;
  return false;
}

/** @param {unknown} value */
export function isTrack(value) {
  return typeof value === 'number' && apply(isSafeInteger, undefined, [value]) && value > 0 && value <= MAX_TRACKS;
}

/** The least left track, 1 with none. @param {readonly unknown[]} tracks */
export function edgeOf(tracks) {
  let edge = Infinity;
  for (let i = 0; i < tracks.length; i++) edge = min(edge, /** @type {number} */ (tracks[i]));
  return edge === Infinity ? 1 : edge;
}

/** The left tracks of our own places. @param {Record<string, Place>} places */
function lefts(places) {
  const names = keysOf(places);
  /** @type {number[]} */ const tracks = [];
  for (let i = 0; i < names.length; i++) append(tracks, places[names[i]].area[1]);
  return tracks;
}

/** Existing fallback rows occupy a full-width track after the last explicit place (seam 1 rule 4).
 * @param {Section} section @param {Frame} frame @param {Frame} reference
 */
function existingPlaces(section, frame, reference) {
  const placed = isPinned(frame) ? frame.places : compactSuggestion(section, reference, frame.cols);
  const names = keysOf(placed);
  /** @type {Area[]} */ const occupied = [];
  let end = 1;
  for (let i = 0; i < names.length; i++) {
    const area = placed[names[i]].area;
    append(occupied, area);
    end = max(end, area[2]);
  }
  const edge = edgeOf(lefts(placed));
  let row = end;
  /** @type {Record<string, Place>} */ const fallback = {};
  for (let i = 0; i < section.blocks.length; i++) {
    const id = section.blocks[i].id;
    if (apply(hasOwn, undefined, [placed, id])) continue;
    /** @type {Area} */ const area = [row, 1, ++row, frame.cols + 1];
    put(fallback, id, { area });
    append(occupied, area);
  }
  return { placed, occupied, end, fallback, edge };
}

/** @param {Area} area @param {number} row @param {number} height */
function crossesRows(area, row, height) {
  return area[0] < row + height && row < area[2];
}

/** First row-major slot from the page's left `edge` (leftEdge). A row opens only at an occupied rectangle's bottom.
 * @param {Area[]} occupied @param {Size} size @param {number} maxRow @param {number} maxCol @param {number} edge
 * @returns {[number, number] | undefined}
 */
function firstSlot(occupied, { rows, cols }, maxRow, maxCol, edge) {
  /** @type {number[]} */ const starts = [1];
  /** @type {Area[]} */ const byColumn = [];
  for (let i = 0; i < occupied.length; i++) {
    if (!includes(starts, occupied[i][2])) append(starts, occupied[i][2]);
    append(byColumn, occupied[i]);
  }
  apply(sort, starts, [(/** @type {number} */ a, /** @type {number} */ b) => a - b]);
  apply(sort, byColumn, [(/** @type {Area} */ a, /** @type {Area} */ b) => a[1] - b[1]]);
  for (let i = 0; i < starts.length; i++) {
    const row = starts[i];
    if (row > maxRow) break;
    let col = edge;
    for (let j = 0; j < byColumn.length; j++) {
      const area = byColumn[j];
      if (!crossesRows(area, row, rows)) continue;
      if (col + cols <= area[1]) break;
      col = max(col, area[3]);
    }
    if (col <= maxCol) return [row, col];
  }
}

/** @param {Section} section @param {Frame} frame @param {Frame} reference @param {Size} size
 * @param {Bounds} opts
 */
export function planFrame(section, frame, reference, size, { row, col, maxRows }) {
  const maxRow = maxRows - size.rows + 1;
  const maxCol = frame.cols - size.cols + 1;
  const explicit = row !== undefined || col !== undefined;
  if (!isTrack(frame.cols) || maxRow < 1 || maxCol < 1
    || (explicit && (!isTrack(row) || !isTrack(col) || row > maxRow || col > maxCol))) {
    throw new OpRefused('template-bounds', 'the template is outside the grid bounds');
  }
  const { placed, occupied, end, fallback, edge } = existingPlaces(section, frame, reference);
  for (let i = 0; explicit && i < occupied.length; i++) {
    const area = occupied[i];
    if (crossesRows(area, row, size.rows) && area[1] < col + size.cols && col < area[3])
      throw new OpRefused('template-overlap', 'the template would overlap an existing block');
  }
  const slot = explicit ? /** @type {[number, number]} */ ([row, col])
    : firstSlot(occupied, size, maxRow, maxCol, min(edge, maxCol));
  if (!slot) throw new OpRefused('template-bounds', 'there is no clean slot within the grid bounds');
  return { slot, places: { ...placed, ...(slot[0] + size.rows > end && fallback) } };
}

