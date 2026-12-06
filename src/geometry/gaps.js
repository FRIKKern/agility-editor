// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/measure-gaps.js
// Also from app/src/drag-spacing.js (its pure rule only). Gaps between areas and equal-gap marks, as data: nothing
// is drawn here, no colour, label text or DOM. Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, ends
// exclusive.

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ n: number, from: number, to: number }} Gap */
/** @typedef {{ axis: 'cols' | 'rows', from: number, to: number, n: number, lo: number, hi: number }} Mark */

/**
 * The columns and rows empty between areas a and b: each { n, from, to } with the lines on either side, or null where
 * the two overlap on that axis. Adjacent areas give n 0.
 * @param {Area} a
 * @param {Area} b
 * @returns {{ col: Gap | null, row: Gap | null }}
 */
export function gaps(a, b) {
  /** @type {(a0: number, a1: number, b0: number, b1: number) => Gap | null} */
  const span = (a0, a1, b0, b1) => {
    if (b0 >= a1) return { n: b0 - a1, from: a1, to: b0 };
    if (a0 >= b1) return { n: a0 - b1, from: b1, to: a0 };
    return null;
  };
  return { col: span(a[1], a[3], b[1], b[3]), row: span(a[0], a[2], b[0], b[2]) };
}

// The axis's start and end index in an area, then the cross axis's.
const AX = { cols: [1, 3, 0, 2], rows: [0, 2, 1, 3] };

/**
 * Gaps of at least one cell from a to its nearest neighbours before and after it on the axis, among areas that share
 * some of its cross span. lo and hi are the shared cross span.
 * @param {Area} a
 * @param {Area[]} others
 * @param {'cols' | 'rows'} axis
 */
function sideGaps(a, others, axis) {
  const [s, e, cs, ce] = AX[axis];
  let before = null, after = null;
  for (const o of others) {
    const lo = Math.max(a[cs], o[cs]), hi = Math.min(a[ce], o[ce]);
    if (lo >= hi) continue;
    if (o[e] <= a[s] && (!before || o[e] > before.from)) before = { from: o[e], to: a[s], lo, hi };
    if (o[s] >= a[e] && (!after || o[s] < after.to)) after = { from: a[e], to: o[s], lo, hi };
  }
  return [before, after].filter((g) => g && g.to - g.from >= 1);
}

/**
 * The gaps to mark on one axis while target is held among the other areas: a gap from the target to a neighbour that
 * equals the gap on its other side (both are marked), or one that equals a gap between two other areas (both marked).
 * Each mark is { axis, from, to, n } in grid lines and cells, with lo and hi its cross span. Marks only, nothing snaps.
 * @param {Area} target
 * @param {Area[]} others
 * @param {'cols' | 'rows'} axis
 * @returns {Mark[]}
 */
export function equalGaps(target, others, axis) {
  const own = sideGaps(target, others, axis), size = (g) => g.to - g.from;
  /** @type {Mark[]} */
  const out = [];
  const add = (g) => {
    if (!out.some((x) => x.from === g.from && x.to === g.to && x.lo === g.lo)) {
      out.push({ axis, from: g.from, to: g.to, n: size(g), lo: g.lo, hi: g.hi });
    }
  };
  if (own.length === 2 && size(own[0]) === size(own[1])) own.forEach(add);
  // A gap between two other areas, each with its nearest neighbour after it.
  const pairs = others.flatMap((o, k) => sideGaps(o, others.filter((_, j) => j !== k), axis)
    .filter((g) => g.from === o[AX[axis][1]]));
  for (const g of own) {
    const match = pairs.find((p) => size(p) === size(g));
    if (match) { add(g); add(match); }
  }
  return out;
}

/**
 * Both axes' marks for target among the other areas.
 * @param {Area} target
 * @param {Area[]} others
 * @returns {Mark[]}
 */
export const spacingMarks = (target, others) => [
  ...equalGaps(target, others, 'cols'),
  ...equalGaps(target, others, 'rows'),
];
