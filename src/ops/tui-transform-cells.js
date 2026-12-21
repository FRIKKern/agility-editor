// Grid areas, terminal cells and focus order for tui-transform.js, over copies tui-transform-read.js made: every
// list item an own item, no hole read through Array.prototype, every comparison counted.
import {
  apply, charge, copy, fail, field, hasOwn, isArray, isSafeInteger, push, reader, round, stopThrown, tuple, within,
} from './tui-transform-read.js';

/** @import { Reads } from './tui-transform-read.js' */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Area }} Region */

export const MIN_PANE_COLS = 24;

/** A dense list of four safe grid lines inside `cols` tracks, else null. @param {Reads} reads @param {unknown} value
 * @param {number} cols @returns {Area | null} */
export function validArea(reads, value, cols) {
  const area = tuple(reads, value, 4);
  if (area === null) return null;
  for (let i = 0; i < 4; i += 1) if (!isSafeInteger(area[i]) || /** @type {number} */ (area[i]) < 1) return null;
  const top = /** @type {number} */ (area[0]), left = /** @type {number} */ (area[1]);
  const bottom = /** @type {number} */ (area[2]), right = /** @type {number} */ (area[3]);
  return top < bottom && left < right && right <= cols + 1 ? [top, left, bottom, right] : null;
}

/** @param {Area} a @param {Area} b */
export const intersectsColumns = (a, b) => a[1] < b[3] && b[1] < a[3];
/** @param {unknown[]} a @param {unknown[]} b */
export const compareStart = (a, b) => /** @type {number} */ (a[0]) - /** @type {number} */ (b[0])
  || /** @type {number} */ (a[1]) - /** @type {number} */ (b[1]);
/** A grid line as compared: a number as it is, anything else NaN, so no object or list is ever converted and no
 * Symbol.toPrimitive, valueOf or toString a prototype supplies can run. @param {unknown} value */
const line = (value) => typeof value === 'number' ? value : NaN;
/** A copied list's own item, or none: no hole reads Array.prototype. @param {unknown[]} list @param {number} at */
export const at = (list, at) => apply(hasOwn, undefined, [list, at]) ? list[at] : undefined;

/** Ids top to bottom, then left to right: a stable merge sort, each comparison counted.
 * @param {Reads} reads @param {{ id: unknown, start: unknown[] }[]} regions */
export function focusOrder(reads, regions) {
  /** @type {typeof regions} */ let from = [];
  for (let i = 0; i < regions.length; i += 1) push(from, regions[i]);
  for (let w = 1; w < from.length; w *= 2) {
    /** @type {typeof regions} */ const to = [];
    for (let s = 0; s < from.length; s += 2 * w) {
      const mid = s + w < from.length ? s + w : from.length, end = s + 2 * w < from.length ? s + 2 * w : from.length;
      for (let i = s, j = mid; i < mid || j < end;) {
        if (i < mid && j < end) charge(reads);
        push(to, i < mid && (j >= end || !(compareStart(from[i].start, from[j].start) > 0)) ? from[i++] : from[j++]);
      }
    }
    from = to;
  }
  /** @type {unknown[]} */ const ids = [];
  for (let i = 0; i < from.length; i += 1) push(ids, from[i].id);
  return ids;
}

/** @param {{ id: unknown, area: unknown[] }} region */
export const regionOf = (region) => ({ __proto__: null, id: region.id,
  start: [line(at(region.area, 0)), line(at(region.area, 1))] });

/** Tab order is top to bottom, then left to right. Every block remains navigable in a read-only surface.
 * @param {readonly Region[]} nodes @returns {string[]} */
export function computeTuiFocusOrder(nodes) {
  const reads = reader();
  return within(reads, () => {
    const list = copy(reads, nodes);
    if (!apply(isArray, undefined, [list])) fail('type', 'terminal focus order needs a list of panes');
    const panes = /** @type {unknown[]} */ (list), regions = [];
    charge(reads, panes.length + 1, 1);
    for (let i = 0; i < panes.length; i += 1) {
      const area = field(at(panes, i), 'area');
      if (!apply(isArray, undefined, [area])) fail('type', 'each terminal pane needs an area');
      push(regions, regionOf({ id: field(at(panes, i), 'id'), area: /** @type {unknown[]} */ (area) }));
    }
    return /** @type {string[]} */ (focusOrder(reads, regions));
  }, stopThrown);
}

/** The cells a Web area takes in `cols` columns, and its Web rows; none when it is too narrow.
 * @param {Reads} reads @param {unknown} area @param {unknown} tracks @param {number} cols */
export function cellArea(reads, area, tracks, cols) {
  if (!isSafeInteger(tracks) || /** @type {number} */ (tracks) < 1) return null;
  const a = validArea(reads, area, /** @type {number} */ (tracks));
  if (a === null) return null;
  const column = (/** @type {number} */ line) => 1 + round((line - 1) / /** @type {number} */ (tracks) * cols);
  const left = column(a[1]), right = column(a[3]);
  return right - left >= MIN_PANE_COLS ? { cell: /** @type {Area} */ ([a[0], left, a[2], right]), rows: a[2] - a[0] }
    : null;
}
