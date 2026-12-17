/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Readonly<Area> }} Rect */
/** @typedef {'cols' | 'rows'} Axis */
/** @typedef {'left' | 'right' | 'cx' | 'top' | 'bottom' | 'cy'} Edge */
/** @typedef {{ axis: Axis, at: number, from: number, to: number, delta: number,
 *   movingEdge: Edge, siblingEdge: Edge, siblingId: string }} Guide */
/** @typedef {'invalid-axis' | 'invalid-bounds' | 'invalid-rects' | 'duplicate-id' |
 *   'block-too-large' | 'insufficient-anchor-space' | 'invalid-gap' | 'insufficient-pack-space'} Conflict */
/** @typedef {{ ok: true, places: Record<string, { area: Area }>, gap: number }
 *   | { ok: false, reason: Conflict }} Plan */
/** @typedef {{ id: string, area: Area }} Box */

// Input is read as own data, once (src/model/own-data.js): no getter, inherited key, hole or trap decides a plan or
// a guide, and none throws. Builtins are taken at load and results defined, so no prototype member is leaned on.

import { ownList, ownRecord } from '../model/own-data.js';

const define = Object.defineProperty, isSafe = Number.isSafeInteger, isFiniteLine = Number.isFinite;
const max = Math.max, min = Math.min, abs = Math.abs, floor = Math.floor;
const hasOwn = Object.hasOwn;

const AXES = /** @type {const} */ ({
  cols: { start: 1, end: 3, crossStart: 0, crossEnd: 2, edges: ['left', 'right', 'cx'] },
  rows: { start: 0, end: 2, crossStart: 1, crossEnd: 3, edges: ['top', 'bottom', 'cy'] },
});
// Edges can meet either edge. Centres align with centres.
const TARGETS = [[0, 1], [0, 1], [2]];

/** Defines own data: no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => define(target, key,
  /** @type {any} */ ({ __proto__: null, value, enumerable: true, writable: true, configurable: true }));
const append = (list, value) => put(list, list.length, value);

/** Own items, or null on a hole or accessor. @param {unknown} value @returns {any[] | null} */
function dense(value) {
  const list = ownList(value);
  return list.length >= 0 && list.items.length === list.length ? list.items : null;
}

/** @param {unknown} value @param {(n: unknown) => boolean} isLine @returns {Area | null} */
function readArea(value, isLine) {
  const lines = dense(value);
  if (!lines || lines.length !== 4) return null;
  const top = lines[0], left = lines[1], bottom = lines[2], right = lines[3];
  return isLine(top) && isLine(left) && isLine(bottom) && isLine(right) && top < bottom && left < right
    ? [top, left, bottom, right] : null;
}

/** @param {unknown} value @param {(n: unknown) => boolean} isLine @returns {Box | null} */
function readRect(value, isLine) {
  const data = ownRecord(value), id = data.id, area = readArea(data.area, isLine);
  return typeof id === 'string' && id.length > 0 && area ? { id, area } : null;
}

const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byPosition = (primary, secondary) => (a, b) =>
  a.area[primary] - b.area[primary] || a.area[secondary] - b.area[secondary] || compareText(a.id, b.id);

/** A stable sort into a fresh list. @template T @param {readonly T[]} list @param {(a: T, b: T) => number} compare
 * @returns {T[]} */
function sorted(list, compare) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let at = out.length;
    for (; at > 0 && compare(out[at - 1], list[i]) > 0; at--) put(out, at, out[at - 1]);
    put(out, at, list[i]);
  }
  return out;
}

/** @param {unknown} rects @param {unknown} bounds @returns {Conflict | { rects: Box[], bounds: Area }} */
function readPlacement(rects, bounds) {
  const limits = readArea(bounds, isSafe), list = dense(rects), ids = {};
  if (!limits || limits[0] < 1 || limits[1] < 1) return 'invalid-bounds';
  if (!list) return 'invalid-rects';
  for (let i = 0; i < list.length; i++) {
    const rect = readRect(list[i], isSafe), area = rect && rect.area;
    if (!rect) return 'invalid-rects';
    if (hasOwn(ids, rect.id)) return 'duplicate-id';
    put(ids, rect.id, i);
    if (area[2] - area[0] > limits[2] - limits[0] || area[3] - area[1] > limits[3] - limits[1]) {
      return 'block-too-large';
    }
    put(list, i, rect);
  }
  return { rects: list, bounds: limits };
}

function clampRect(rect, bounds) {
  const area = rect.area, height = area[2] - area[0], width = area[3] - area[1];
  const top = max(bounds[0], min(area[0], bounds[2] - height));
  const left = max(bounds[1], min(area[1], bounds[3] - width));
  return { id: rect.id, area: [top, left, top + height, left + width] };
}

/** @returns {Plan} */
function placed(rects, gap) {
  /** @type {Record<string, { area: Area }>} */ const places = {};
  for (let i = 0; i < rects.length; i++) put(places, rects[i].id, { area: rects[i].area });
  return { ok: true, places, gap };
}

/**
 * Distribute in grid order between the leading and trailing edges of the selection. Anchors are chosen from the
 * input positions, then each box is clamped into bounds without resizing. The gaps are the integer cells nearest
 * equal spacing, balanced across the span. The returned gap is their mean, or zero for fewer than two boxes.
 * @param {readonly Rect[]} rects
 * @param {Axis} axis
 * @param {Readonly<Area>} bounds grid lines, 1-based and end-exclusive, in area order
 * @returns {Plan}
 */
export function planEqualGapDistribution(rects, axis, bounds) {
  if (axis !== 'cols' && axis !== 'rows') return { ok: false, reason: 'invalid-axis' };
  const read = readPlacement(rects, bounds);
  if (typeof read === 'string') return { ok: false, reason: read };

  const start = AXES[axis].start, end = AXES[axis].end;
  const boxes = sorted(read.rects, byPosition(start, end));
  // On ties, take the last trailing edge in grid order, so tied anchors remain distinct when possible.
  let trailing = 0;
  for (let i = 1; i < boxes.length; i++) {
    if (boxes[i].area[end] >= boxes[trailing].area[end]) trailing = i;
  }
  for (let i = 0; i < boxes.length; i++) put(boxes, i, clampRect(boxes[i], read.bounds));
  if (boxes.length < 2) return placed(boxes, 0);
  if (trailing === 0) return { ok: false, reason: 'insufficient-anchor-space' };
  const first = boxes[0], last = boxes[trailing], all = [first];
  let free = last.area[start] - first.area[end];
  for (let i = 1; i < boxes.length; i++) {
    if (i === trailing) continue;
    append(all, boxes[i]);
    free -= boxes[i].area[end] - boxes[i].area[start];
  }
  if (free < 0) return { ok: false, reason: 'insufficient-anchor-space' };

  const count = all.length;
  const whole = floor(free / count), extra = free % count;
  let cursor = first.area[end], remainder = floor(count / 2);
  for (let i = 1; i < count; i++) {
    const area = all[i].area, size = area[end] - area[start];
    remainder += extra;
    cursor += whole;
    if (remainder >= count) {
      cursor++;
      remainder -= count;
    }
    area[start] = cursor;
    area[end] = cursor + size;
    cursor = area[end];
  }
  append(all, last);
  return placed(all, free / count);
}

function edgeLines(area, start, end) {
  return [area[start], area[end], area[start] / 2 + area[end] / 2];
}

function axisGuides(moving, siblings, axis, tolerance) {
  const spec = AXES[axis], edges = spec.edges, movingLines = edgeLines(moving.area, spec.start, spec.end);
  /** @type {Guide[]} */
  const guides = [];
  for (let s = 0; s < siblings.length; s++) {
    const id = siblings[s].id, area = siblings[s].area, siblingLines = edgeLines(area, spec.start, spec.end);
    const from = min(moving.area[spec.crossStart], area[spec.crossStart]);
    const to = max(moving.area[spec.crossEnd], area[spec.crossEnd]);
    for (let edge = 0; edge < edges.length; edge++) {
      for (let t = 0; t < TARGETS[edge].length; t++) {
        const target = TARGETS[edge][t], at = siblingLines[target];
        const delta = at - movingLines[edge] || 0;
        if (abs(delta) <= tolerance) {
          append(guides, { axis, at, from, to, delta, movingEdge: edges[edge], siblingEdge: edges[target],
            siblingId: id });
        }
      }
    }
  }
  return sorted(guides, (a, b) => a.at - b.at || compareText(a.movingEdge, b.movingEdge)
    || compareText(a.siblingEdge, b.siblingEdge) || compareText(a.siblingId, b.siblingId)
    || a.from - b.from || a.to - b.to);
}

function closestDelta(guides) {
  let best = null;
  for (let i = 0; i < guides.length; i++) {
    const guide = guides[i], distance = abs(guide.delta), closest = best ? abs(best.delta) : Infinity;
    if (distance < closest || (best && distance === closest
      && guide.movingEdge === guide.siblingEdge && best.movingEdge !== best.siblingEdge)) best = guide;
  }
  return best ? best.delta : 0;
}

/**
 * Return candidate guide segments (columns, then rows, each ordered by line) and the nearest delta per axis.
 * On equal distances, prefer matching edges, then the first guide in line order. Invalid siblings and the
 * moving block itself are ignored. Lines may be fractional and tolerance uses the same units (default 0.5).
 * @param {Rect} movingRect
 * @param {readonly Rect[]} siblingRects
 * @param {{ tolerance?: number }} [opts]
 * @returns {{ guides: Guide[], delta: { x: number, y: number } }}
 */
export function findSnapGuides(movingRect, siblingRects, opts) {
  const tolerance = ownRecord(opts).tolerance ?? 0.5, list = ownList(siblingRects);
  const moving = readRect(movingRect, isFiniteLine), siblings = [];
  if (!isFiniteLine(tolerance) || tolerance < 0 || !moving || list.length < 0) {
    return { guides: [], delta: { x: 0, y: 0 } };
  }
  for (let i = 0; i < list.items.length; i++) {
    const rect = readRect(list.items[i], isFiniteLine);
    if (rect && rect.id !== moving.id) append(siblings, rect);
  }
  const cols = axisGuides(moving, siblings, 'cols', tolerance);
  const rows = axisGuides(moving, siblings, 'rows', tolerance);
  const guides = sorted(cols, () => 0);
  for (let i = 0; i < rows.length; i++) append(guides, rows[i]);
  return { guides, delta: { x: closestDelta(cols), y: closestDelta(rows) } };
}

/** @returns {Area | null} */
function firstSlot(box, packed, bounds, gap) {
  const height = box.area[2] - box.area[0], width = box.area[3] - box.area[1];
  const lastRow = bounds[2] - height, lastCol = bounds[3] - width, rows = [bounds[0]];
  for (let i = 0; i < packed.length; i++) {
    if (lastRow - packed[i].area[2] >= gap) append(rows, packed[i].area[2] + gap);
  }
  const byRow = sorted(rows, (a, b) => a - b), byColumn = sorted(packed, byPosition(1, 3));
  // A lower row can open space only once we clear a packed box's bottom edge and gap.
  for (let r = 0; r < byRow.length; r++) {
    const row = byRow[r];
    if (r > 0 && row === byRow[r - 1]) continue;
    let col = bounds[1];
    for (let i = 0; i < byColumn.length; i++) {
      const area = byColumn[i].area;
      if (row - area[2] >= gap || area[0] - row - height >= gap) continue;
      if (area[1] - col - width >= gap) break;
      col = max(col, area[3] + gap);
      if (col > lastCol) break;
    }
    if (col <= lastCol) return [row, col, row + height, col + width];
  }
  return null;
}

/**
 * Pack in original top/left order, with block ids breaking ties. Place each box at its first available grid
 * position, scanning from top to bottom and left to right. The gap is a minimum separation on one axis per pair.
 * If that order runs out of space, fail the whole plan.
 * @param {readonly Rect[]} rects
 * @param {Readonly<Area>} bounds grid lines, 1-based and end-exclusive, in area order
 * @param {number} [gap]
 * @returns {Plan}
 */
export function planTidyPack(rects, bounds, gap = 0) {
  if (!isSafe(gap) || gap < 0) return { ok: false, reason: 'invalid-gap' };
  const read = readPlacement(rects, bounds);
  if (typeof read === 'string') return { ok: false, reason: read };

  const ordered = sorted(read.rects, byPosition(0, 1)), packed = [];
  for (let i = 0; i < ordered.length; i++) {
    const area = firstSlot(ordered[i], packed, read.bounds, gap);
    if (!area) return { ok: false, reason: 'insufficient-pack-space' };
    put(packed, i, { id: ordered[i].id, area });
  }
  return placed(packed, gap);
}
