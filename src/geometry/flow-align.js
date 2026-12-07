import { areaToRect } from './breakpoints.js';
import { findSnapGuides, planEqualGapDistribution } from './distribute.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Readonly<Area> }} BlockRect */
/** @typedef {import('./breakpoints.js').Rect & { id: string }} PixelRect */
/** @typedef {Parameters<typeof areaToRect>[0]} Grid */
/** @typedef {keyof typeof ALIGNMENTS | 'distribute-horizontal' | 'distribute-vertical'} AlignMode */
/** @typedef {ReturnType<typeof planEqualGapDistribution> | { ok: false, reason: 'invalid-mode' }} AlignPlan */

const ALIGNMENTS = /** @type {const} */ ({
  left: { axis: 1, anchor: 0 },
  center: { axis: 1, anchor: 0.5 },
  right: { axis: 1, anchor: 1 },
  top: { axis: 0, anchor: 0 },
  middle: { axis: 0, anchor: 0.5 },
  bottom: { axis: 0, anchor: 1 },
});

/** @param {unknown} value @returns {value is Readonly<Area>} */
function isGridArea(value) {
  if (!Array.isArray(value) || value.length !== 4) return false;
  const [top, left, bottom, right] = value;
  return [top, left, bottom, right].every(Number.isSafeInteger) && top < bottom && left < right;
}

/**
 * Align to the selection's clamped envelope on the chosen axis. Half-cell center ties favor the leading line.
 * Distribution keeps the selection's outer anchors and balances whole-cell gutters. A selection that cannot
 * fit without resizing (or overlaps in a distribution plan with insufficient anchor space) fails as a unit.
 * Places are detached from the input. Gap is the mean gutter for distribution and zero for alignment.
 * @param {readonly BlockRect[]} selected
 * @param {AlignMode} mode
 * @param {Readonly<Area>} bounds 1-based, end-exclusive section grid lines
 * @returns {AlignPlan}
 */
export function alignBlocks(selected, mode, bounds) {
  if (mode === 'distribute-horizontal') return planEqualGapDistribution(selected, 'cols', bounds);
  if (mode === 'distribute-vertical') return planEqualGapDistribution(selected, 'rows', bounds);
  if (!Object.hasOwn(ALIGNMENTS, mode)) return { ok: false, reason: 'invalid-mode' };
  if (!isGridArea(bounds) || bounds[0] < 1 || bounds[1] < 1) return { ok: false, reason: 'invalid-bounds' };
  if (!Array.isArray(selected)) return { ok: false, reason: 'invalid-rects' };

  const { axis, anchor } = ALIGNMENTS[mode];
  const end = axis + 2;
  const [minTop, minLeft, maxBottom, maxRight] = bounds;
  const ids = new Set();
  /** @type {{ id: string, area: Area }[]} */
  const boxes = [];
  let first = bounds[end], last = bounds[axis];
  for (const rect of selected) {
    if (typeof rect?.id !== 'string' || !rect.id.length || !isGridArea(rect.area)) {
      return { ok: false, reason: 'invalid-rects' };
    }
    if (ids.has(rect.id)) return { ok: false, reason: 'duplicate-id' };
    ids.add(rect.id);
    const [top, left, bottom, right] = rect.area;
    const height = bottom - top, width = right - left;
    if (height > maxBottom - minTop || width > maxRight - minLeft) {
      return { ok: false, reason: 'block-too-large' };
    }
    const y = Math.max(minTop, Math.min(top, maxBottom - height));
    const x = Math.max(minLeft, Math.min(left, maxRight - width));
    /** @type {Area} */
    const area = [y, x, y + height, x + width];
    first = Math.min(first, area[axis]);
    last = Math.max(last, area[end]);
    boxes.push({ id: rect.id, area });
  }

  boxes.sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
  const places = Object.fromEntries(boxes.map(({ id, area }) => {
    const span = area[end] - area[axis];
    area[axis] = first + Math.floor((last - first - span) * anchor);
    area[end] = area[axis] + span;
    return [id, { area }];
  }));
  return { ok: true, places, gap: 0 };
}

/**
 * Round Y to the nearest baseline and height to the nearest whole step, with at least one step of height.
 * The origin offsets Y only. Exact half-step ties round toward the greater baseline or height.
 * @param {Readonly<{ y: number, height: number }>} box
 * @param {Readonly<{ step: number, origin?: number }>} grid
 * @returns {{ y: number, height: number }}
 * @throws {RangeError} if a value is nonfinite, if step or height is nonpositive, or if snapping overflows
 */
export function snapToBaselineGrid({ y, height }, { step, origin = 0 }) {
  if (![y, height, step, origin].every(Number.isFinite) || height <= 0 || step <= 0) {
    throw new RangeError('baseline snapping needs finite values and a positive height and step');
  }
  const snappedY = origin + Math.round((y - origin) / step) * step;
  const snappedHeight = Math.max(1, Math.round(height / step)) * step;
  if (!Number.isFinite(snappedY) || !Number.isFinite(snappedHeight)) {
    throw new RangeError('baseline snapping exceeds finite coordinates');
  }
  return { y: snappedY || 0, height: snappedHeight };
}

/** @param {string} id @param {Readonly<import('./breakpoints.js').Rect>} rect */
function pixelEdges(id, { x, y, width, height }) {
  /** @type {Area} */
  const area = [y, x, y + height, x + width];
  return { id, area };
}

/**
 * Compare the moving pixel rectangle to sibling areas painted on the active frame's grid snapshot.
 * Candidates and nearest deltas use CSS pixels on both wide (desktop) and compact frames.
 * Siblings outside the grid columns, invalid areas and the moving block itself are ignored.
 * @param {Readonly<PixelRect>} moving
 * @param {readonly BlockRect[]} siblings areas from the same frame as the grid
 * @param {Grid} grid resolved grid snapshot for the active frame
 * @param {Readonly<{ tolerance?: number }>} [options] inclusive distance, in CSS pixels
 * @returns {ReturnType<typeof findSnapGuides>}
 */
export function computeSmartGuides(moving, siblings, grid, { tolerance = 4 } = {}) {
  if (!moving || !Array.isArray(siblings) || !Number.isFinite(tolerance) || tolerance < 0) {
    return { guides: [], delta: { x: 0, y: 0 } };
  }
  const lastColumn = grid.colEnd.length + 1;
  const targets = [];
  for (const sibling of siblings) {
    if (typeof sibling?.id !== 'string' || !sibling.id.length || sibling.id === moving.id) continue;
    const { area } = sibling;
    if (!isGridArea(area) || area[0] < 1 || area[1] < 1 || area[3] > lastColumn) continue;
    targets.push(pixelEdges(sibling.id, areaToRect(grid, [...area])));
  }
  return findSnapGuides(pixelEdges(moving.id, moving), targets, { tolerance });
}
