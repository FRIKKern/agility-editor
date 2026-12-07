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

const AXES = /** @type {const} */ ({
  cols: { start: 1, end: 3, crossStart: 0, crossEnd: 2, edges: ['left', 'right', 'cx'] },
  rows: { start: 0, end: 2, crossStart: 1, crossEnd: 3, edges: ['top', 'bottom', 'cy'] },
});

const compareText = (a, b) => (a < b ? -1 : Number(a > b));
const byPosition = (primary, secondary) => (a, b) =>
  a.area[primary] - b.area[primary] || a.area[secondary] - b.area[secondary] || compareText(a.id, b.id);

/** @param {unknown} area @param {(n: unknown) => boolean} isLine */
function validArea(area, isLine) {
  if (!Array.isArray(area) || area.length !== 4) return false;
  const [top, left, bottom, right] = area;
  return [top, left, bottom, right].every(isLine) && top < bottom && left < right;
}

const validRect = (rect, isLine) =>
  typeof rect?.id === 'string' && rect.id.length > 0 && validArea(rect.area, isLine);

/** @param {readonly Rect[]} rects @param {Readonly<Area>} bounds @returns {Conflict | null} */
function placementConflict(rects, bounds) {
  if (!validArea(bounds, Number.isSafeInteger) || bounds[0] < 1 || bounds[1] < 1) return 'invalid-bounds';
  if (!Array.isArray(rects)) return 'invalid-rects';
  const ids = new Set();
  for (const rect of rects) {
    if (!validRect(rect, Number.isSafeInteger)) return 'invalid-rects';
    if (ids.has(rect.id)) return 'duplicate-id';
    ids.add(rect.id);
    const [top, left, bottom, right] = rect.area;
    if (bottom - top > bounds[2] - bounds[0] || right - left > bounds[3] - bounds[1]) return 'block-too-large';
  }
  return null;
}

/** @param {Rect} rect @param {Readonly<Area>} bounds @returns {{ id: string, area: Area }} */
function clampRect({ id, area }, bounds) {
  const height = area[2] - area[0], width = area[3] - area[1];
  const top = Math.max(bounds[0], Math.min(area[0], bounds[2] - height));
  const left = Math.max(bounds[1], Math.min(area[1], bounds[3] - width));
  return { id, area: [top, left, top + height, left + width] };
}

/** @param {{ id: string, area: Area }[]} rects @param {number} gap @returns {Plan} */
function placed(rects, gap) {
  const places = Object.fromEntries(rects.map(({ id, area }) => [id, { area }]));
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
  const reason = placementConflict(rects, bounds);
  if (reason) return { ok: false, reason };

  const { start, end } = AXES[axis];
  const ordered = [...rects].sort(byPosition(start, end));
  if (ordered.length < 2) return placed(ordered.map((rect) => clampRect(rect, bounds)), 0);

  // On ties, take the last trailing edge in grid order, so tied anchors remain distinct when possible.
  let trailing = 0;
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].area[end] >= ordered[trailing].area[end]) trailing = i;
  }
  if (trailing === 0) return { ok: false, reason: 'insufficient-anchor-space' };
  const boxes = ordered.map((rect) => clampRect(rect, bounds));
  const [last] = boxes.splice(trailing, 1);
  const first = boxes.shift();
  let free = last.area[start] - first.area[end];
  for (const { area } of boxes) free -= area[end] - area[start];
  if (free < 0) return { ok: false, reason: 'insufficient-anchor-space' };

  const count = boxes.length + 1;
  const whole = Math.floor(free / count), extra = free % count;
  let cursor = first.area[end], remainder = Math.floor(count / 2);
  for (const { area } of boxes) {
    const size = area[end] - area[start];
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
  return placed([first, ...boxes, last], free / count);
}

/** @param {Readonly<Area>} area @param {number} start @param {number} end */
function edgeLines(area, start, end) {
  return [area[start], area[end], area[start] / 2 + area[end] / 2];
}

/** @param {Rect} moving @param {Rect[]} siblings @param {Axis} axis @param {number} tolerance */
function axisGuides(moving, siblings, axis, tolerance) {
  const { start, end, crossStart, crossEnd, edges } = AXES[axis];
  const movingLines = edgeLines(moving.area, start, end);
  /** @type {Guide[]} */
  const guides = [];
  for (const { id, area } of siblings) {
    const siblingLines = edgeLines(area, start, end);
    const from = Math.min(moving.area[crossStart], area[crossStart]);
    const to = Math.max(moving.area[crossEnd], area[crossEnd]);
    for (let own = 0; own < edges.length; own++) {
      // Edges can meet either edge. Centres align with centres.
      const targets = own === 2 ? [2] : [0, 1];
      for (const target of targets) {
        const at = siblingLines[target];
        const delta = at - movingLines[own] || 0;
        if (Math.abs(delta) <= tolerance) {
          guides.push({ axis, at, from, to, delta, movingEdge: edges[own], siblingEdge: edges[target], siblingId: id });
        }
      }
    }
  }
  return guides.sort((a, b) => a.at - b.at || compareText(a.movingEdge, b.movingEdge)
    || compareText(a.siblingEdge, b.siblingEdge) || compareText(a.siblingId, b.siblingId)
    || a.from - b.from || a.to - b.to);
}

/** @param {Guide[]} guides */
function closestDelta(guides) {
  let best = null;
  for (const guide of guides) {
    const distance = Math.abs(guide.delta);
    const closest = best ? Math.abs(best.delta) : Infinity;
    if (distance < closest || (distance === closest
      && guide.movingEdge === guide.siblingEdge && best.movingEdge !== best.siblingEdge)) best = guide;
  }
  return best?.delta ?? 0;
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
  const tolerance = opts?.tolerance ?? 0.5;
  if (!Number.isFinite(tolerance) || tolerance < 0 || !validRect(movingRect, Number.isFinite)
    || !Array.isArray(siblingRects)) return { guides: [], delta: { x: 0, y: 0 } };

  const siblings = siblingRects.filter((rect) => validRect(rect, Number.isFinite) && rect.id !== movingRect.id);
  const cols = axisGuides(movingRect, siblings, 'cols', tolerance);
  const rows = axisGuides(movingRect, siblings, 'rows', tolerance);
  return { guides: [...cols, ...rows], delta: { x: closestDelta(cols), y: closestDelta(rows) } };
}

/** @param {Rect} box @param {Rect[]} packed @param {Readonly<Area>} bounds @param {number} gap
 * @returns {Area | null} */
function firstSlot(box, packed, bounds, gap) {
  const height = box.area[2] - box.area[0], width = box.area[3] - box.area[1];
  const lastRow = bounds[2] - height, lastCol = bounds[3] - width;
  const rows = new Set([bounds[0]]);
  for (const { area } of packed) {
    if (lastRow - area[2] >= gap) rows.add(area[2] + gap);
  }
  const byColumn = [...packed].sort(byPosition(1, 3));
  // A lower row can open space only once we clear a packed box's bottom edge and gap.
  for (const row of [...rows].sort((a, b) => a - b)) {
    let col = bounds[1];
    for (const { area: [top, left, bottom, right] } of byColumn) {
      if (row - bottom >= gap || top - row - height >= gap) continue;
      if (left - col - width >= gap) break;
      col = Math.max(col, right + gap);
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
  if (!Number.isSafeInteger(gap) || gap < 0) return { ok: false, reason: 'invalid-gap' };
  const reason = placementConflict(rects, bounds);
  if (reason) return { ok: false, reason };

  const ordered = [...rects].sort(byPosition(0, 1));
  const packed = [];
  for (const rect of ordered) {
    const area = firstSlot(rect, packed, bounds, gap);
    if (!area) return { ok: false, reason: 'insufficient-pack-space' };
    packed.push({ id: rect.id, area });
  }
  return placed(packed, gap);
}
