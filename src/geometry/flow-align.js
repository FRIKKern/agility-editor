import { areaToRect } from './breakpoints.js';
import { findSnapGuides, planEqualGapDistribution } from './distribute.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Readonly<Area> }} BlockRect */
/** @typedef {ReturnType<typeof areaToRect>} Rect */
/** @typedef {Rect & { id: string }} PixelRect */
/** @typedef {Parameters<typeof areaToRect>[0]} Grid */
/** @typedef {keyof typeof ALIGNMENTS | 'distribute-horizontal' | 'distribute-vertical'} AlignMode */
/** @typedef {Readonly<{ ok: false, reason: import('./distribute.js').Conflict | 'invalid-mode' }> |
 *   Readonly<{ ok: true, places: Readonly<Record<string, Readonly<{ area: Readonly<Area> }>>>,
 *   gap: number }>} AlignPlan */
/** @typedef {Readonly<{ guides: readonly Readonly<import('./distribute.js').Guide>[],
 *   delta: Readonly<{ x: number, y: number }> }>} GuideResult */

const ALIGNMENTS = /** @type {const} */ ({
  left: { axis: 1, anchor: 0 },
  center: { axis: 1, anchor: 0.5 },
  right: { axis: 1, anchor: 1 },
  top: { axis: 0, anchor: 0 },
  middle: { axis: 0, anchor: 0.5 },
  bottom: { axis: 0, anchor: 1 },
});

/** @param {unknown} value @returns {value is object} */
function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** @param {object} value @param {string | number} key @param {number} [fallback] */
function ownData(value, key, fallback) {
  const field = Object.getOwnPropertyDescriptor(value, key);
  if (!field) return fallback;
  // A supplied accessor is invalid, even for an optional field.
  if (Object.hasOwn(field, 'value')) return field.value === undefined ? fallback : field.value;
}

/** @param {unknown} value */
function arrayLength(value) {
  const length = Array.isArray(value) ? ownData(value, 'length') : undefined;
  return Number.isInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** @param {unknown} value @returns {Area | null} */
function readGridArea(value) {
  if (!Array.isArray(value) || arrayLength(value) !== 4) return null;
  /** @type {Area} */
  const area = [ownData(value, 0), ownData(value, 1), ownData(value, 2), ownData(value, 3)];
  return area.every(Number.isSafeInteger) && area[0] < area[2] && area[1] < area[3] ? area : null;
}

/** @param {unknown} value */
function readBlock(value) {
  if (!isPlainObject(value)) return null;
  const id = ownData(value, 'id');
  if (typeof id !== 'string' || !id.length) return null;
  const area = readGridArea(ownData(value, 'area'));
  return area ? { id, area } : null;
}

/** @param {AlignPlan} plan @returns {AlignPlan} */
function freezePlan(plan) {
  if (plan.ok) {
    Object.values(plan.places).forEach((place) => {
      Object.freeze(place.area);
      Object.freeze(place);
    });
    Object.freeze(plan.places);
  }
  return Object.freeze(plan);
}

/**
 * Align to the selection's clamped envelope on the chosen axis. Half-cell center ties favor the leading line.
 * Distribution keeps the selection's outer anchors and balances whole-cell gutters. A selection that cannot
 * fit without resizing (or overlaps in a distribution plan with insufficient anchor space) fails as a unit.
 * Plans are frozen and detached from the input. Gap is the mean gutter for distribution and zero for alignment.
 * @param {readonly BlockRect[]} selected
 * @param {AlignMode} mode
 * @param {Readonly<Area>} bounds 1-based, end-exclusive section grid lines
 * @returns {AlignPlan}
 */
export function alignBlocks(selected, mode, bounds) {
  const distribute = mode === 'distribute-horizontal' || mode === 'distribute-vertical';
  if (typeof mode !== 'string' || (!distribute && !Object.hasOwn(ALIGNMENTS, mode))) {
    return freezePlan({ ok: false, reason: 'invalid-mode' });
  }
  const limits = readGridArea(bounds);
  if (!limits || limits[0] < 1 || limits[1] < 1) return freezePlan({ ok: false, reason: 'invalid-bounds' });
  const length = arrayLength(selected);
  if (length < 0) return freezePlan({ ok: false, reason: 'invalid-rects' });

  const [minTop, minLeft, maxBottom, maxRight] = limits;
  const ids = new Set();
  /** @type {NonNullable<ReturnType<typeof readBlock>>[]} */
  const boxes = [];
  for (let i = 0; i < length; i++) {
    const box = readBlock(ownData(selected, i));
    if (!box) return freezePlan({ ok: false, reason: 'invalid-rects' });
    if (ids.has(box.id)) return freezePlan({ ok: false, reason: 'duplicate-id' });
    ids.add(box.id);
    const [top, left, bottom, right] = box.area;
    if (bottom - top > maxBottom - minTop || right - left > maxRight - minLeft) {
      return freezePlan({ ok: false, reason: 'block-too-large' });
    }
    boxes.push(box);
  }
  if (distribute) {
    const axis = mode === 'distribute-horizontal' ? 'cols' : 'rows';
    return freezePlan(planEqualGapDistribution(boxes, axis, limits));
  }

  const { axis, anchor } = ALIGNMENTS[mode];
  const end = axis + 2;
  let first = limits[end], last = limits[axis];
  boxes.forEach(({ area }) => {
    const [top, left, bottom, right] = area;
    const height = bottom - top, width = right - left;
    const y = Math.max(minTop, Math.min(top, maxBottom - height));
    const x = Math.max(minLeft, Math.min(left, maxRight - width));
    area[0] = y;
    area[1] = x;
    area[2] = y + height;
    area[3] = x + width;
    first = Math.min(first, area[axis]);
    last = Math.max(last, area[end]);
  });

  boxes.sort((a, b) => a.id < b.id ? -1 : Number(a.id > b.id));
  const places = Object.fromEntries(boxes.map(({ id, area }) => {
    const span = area[end] - area[axis];
    area[axis] = first + Math.floor((last - first - span) * anchor);
    area[end] = area[axis] + span;
    return [id, { area }];
  }));
  return freezePlan({ ok: true, places, gap: 0 });
}

/**
 * Round Y to the nearest baseline and height to the nearest whole step, with at least one step of height.
 * The origin offsets Y only. Exact half-step ties round toward the greater baseline or height.
 * @param {Readonly<{ y: number, height: number }>} box
 * @param {Readonly<{ step: number, origin?: number }>} grid
 * @returns {Readonly<{ y: number, height: number }>}
 * @throws {RangeError} for invalid input or if snapping overflows
 */
export function snapToBaselineGrid(box, grid) {
  if (!isPlainObject(box) || !isPlainObject(grid)) {
    throw new RangeError('baseline snapping needs a plain box and grid');
  }
  const y = ownData(box, 'y'), height = ownData(box, 'height');
  const step = ownData(grid, 'step'), origin = ownData(grid, 'origin', 0);
  if (![y, height, step, origin].every(Number.isFinite) || height <= 0 || step <= 0) {
    throw new RangeError('baseline snapping needs finite values and a positive height and step');
  }
  const snappedY = origin + Math.round((y - origin) / step) * step;
  const snappedHeight = Math.max(1, Math.round(height / step)) * step;
  if (!Number.isFinite(snappedY) || !Number.isFinite(snappedHeight)) {
    throw new RangeError('baseline snapping exceeds finite coordinates');
  }
  return Object.freeze({ y: snappedY || 0, height: snappedHeight });
}

/** @param {string} id @param {Readonly<Rect>} rect */
function pixelEdges(id, { x, y, width, height }) {
  /** @type {Area} */
  const area = [y, x, y + height, x + width];
  return { id, area };
}

/** @param {unknown} value @returns {number[] | null} */
function readColumnEdges(value) {
  if (!Array.isArray(value)) return null;
  const length = arrayLength(value);
  if (length < 1) return null;
  const edges = [];
  for (let i = 0; i < length; i++) {
    const edge = ownData(value, i);
    if (!Number.isFinite(edge)) return null;
    edges.push(edge);
  }
  return edges;
}

/** @param {unknown} value */
function readGuideGrid(value) {
  if (!isPlainObject(value)) return null;
  const pitch = ownData(value, 'pitch'), rg = ownData(value, 'rg'), top = ownData(value, 'top', 0);
  if (![pitch, rg, top].every(Number.isFinite) || pitch <= 0 || rg < 0) return null;
  const colStart = readColumnEdges(ownData(value, 'colStart'));
  const colEnd = readColumnEdges(ownData(value, 'colEnd'));
  if (!colStart || !colEnd || colStart.length !== colEnd.length) return null;
  // These are all the snapshot fields used by areaToRect.
  return /** @type {Grid} */ ({ colStart, colEnd, pitch, rg, top });
}

/** @param {ReturnType<typeof findSnapGuides>} result @returns {GuideResult} */
function freezeGuides(result) {
  result.guides.forEach((guide) => Object.freeze(guide));
  Object.freeze(result.guides);
  Object.freeze(result.delta);
  return Object.freeze(result);
}

const EMPTY_GUIDES = freezeGuides({ guides: [], delta: { x: 0, y: 0 } });

/**
 * Compare the moving pixel rectangle to sibling areas painted on the active frame's grid snapshot.
 * Candidates and nearest deltas use CSS pixels on both wide (desktop) and compact frames.
 * Siblings outside the grid columns, invalid areas and the moving block itself are ignored.
 * @param {Readonly<PixelRect>} moving
 * @param {readonly BlockRect[]} siblings areas from the same frame as the grid
 * @param {Grid} grid resolved grid snapshot for the active frame
 * @param {Readonly<{ tolerance?: number }>} [options] inclusive distance, in CSS pixels
 * @returns {GuideResult}
 */
export function computeSmartGuides(moving, siblings, grid, options = {}) {
  if (!isPlainObject(moving) || !isPlainObject(options)) return EMPTY_GUIDES;
  const length = arrayLength(siblings);
  const tolerance = ownData(options, 'tolerance', 4);
  if (length < 0 || !Number.isFinite(tolerance) || tolerance < 0) return EMPTY_GUIDES;
  const id = ownData(moving, 'id');
  const x = ownData(moving, 'x'), y = ownData(moving, 'y');
  const width = ownData(moving, 'width'), height = ownData(moving, 'height');
  if (typeof id !== 'string' || !id.length || ![x, y, width, height].every(Number.isFinite)) return EMPTY_GUIDES;
  const snapshot = readGuideGrid(grid);
  if (!snapshot) return EMPTY_GUIDES;
  const lastColumn = snapshot.colEnd.length + 1;
  const targets = [];
  for (let i = 0; i < length; i++) {
    const sibling = readBlock(ownData(siblings, i));
    if (!sibling || sibling.id === id) continue;
    const { area } = sibling;
    if (area[0] < 1 || area[1] < 1 || area[3] > lastColumn) continue;
    targets.push(pixelEdges(sibling.id, areaToRect(snapshot, area)));
  }
  return freezeGuides(findSnapGuides(pixelEdges(id, { x, y, width, height }), targets, { tolerance }));
}
