// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/measure-gaps.js
// Also from app/src/drag-spacing.js (its pure rule only). Gaps between areas and equal-gap marks, as data: nothing
// is drawn here, no colour, label text or DOM. Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, ends
// exclusive. Areas and lists of areas are read as own data: no getter or Array.prototype member runs, a prototype
// never supplies a line or an area, a list length is read once and must be one, and a hostile proxy reads as no data
// instead of throwing.

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ n: number, from: number, to: number }} Gap */
/** @typedef {{ axis: 'cols' | 'rows', from: number, to: number, n: number, lo: number, hi: number }} Mark */
/** @typedef {{ from: number, to: number, lo: number, hi: number }} Side */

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

/** The list's own index keys below `length`, ascending, so a sparse list is not walked hole by hole; null when a trap
 * throws. @param {unknown} list @param {number} length @returns {number[] | null} */
function indexes(list, length) {
  /** @type {PropertyKey[]} */ let keys;
  try {
    keys = Reflect.ownKeys(/** @type {object} */ (list));
  } catch {
    return null;
  }
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const index = typeof key === 'string' ? Number(key) : -1;
    if (!Number.isSafeInteger(index) || index < 0 || index >= length || String(index) !== key) continue;
    let at = out.length;
    for (; at > 0 && out[at - 1] > index; at -= 1) put(out, at, out[at - 1]);
    put(out, at, index);
  }
  return out;
}

/** A copy of `value` when it is an area: four own finite lines, each start at or before its end.
 * @param {unknown} value @returns {Area | undefined} */
function areaOf(value) {
  if (lengthOf(value) !== 4) return undefined;
  /** @type {number[]} */ const area = [];
  for (let i = 0; i < 4; i += 1) {
    const line = own(value, i);
    if (typeof line !== 'number' || !Number.isFinite(line)) return undefined;
    put(area, i, line);
  }
  return area[0] <= area[2] && area[1] <= area[3] ? /** @type {Area} */ (area) : undefined;
}

/** Copies of the areas in `list`, in order; a hole or an item that is no area is skipped. null when it is no list.
 * @param {unknown} list @returns {Area[] | null} */
function areasOf(list) {
  const length = lengthOf(list);
  const present = length < 0 ? null : indexes(list, length);
  if (present === null) return null;
  /** @type {Area[]} */ const out = [];
  for (let i = 0; i < present.length; i += 1) {
    const area = areaOf(own(list, present[i]));
    if (area !== undefined) put(out, out.length, area);
  }
  return out;
}

/** @param {number} a0 @param {number} a1 @param {number} b0 @param {number} b1 @returns {Gap | null} */
function span(a0, a1, b0, b1) {
  const gap = b0 >= a1 ? { n: b0 - a1, from: a1, to: b0 } : a0 >= b1 ? { n: a0 - b1, from: b1, to: a0 } : null;
  return gap !== null && Number.isFinite(gap.n) ? gap : null;
}

/**
 * The columns and rows empty between areas a and b: each { n, from, to } with the lines on either side, or null where
 * the two overlap on that axis or the gap is not a finite number. Adjacent areas give n 0. What is no area has no gaps.
 * @param {Area} a
 * @param {Area} b
 * @returns {{ col: Gap | null, row: Gap | null }}
 */
export function gaps(a, b) {
  const p = areaOf(a), q = areaOf(b);
  if (p === undefined || q === undefined) return { col: null, row: null };
  return { col: span(p[1], p[3], q[1], q[3]), row: span(p[0], p[2], q[0], q[2]) };
}

// The axis's start and end index in an area, then the cross axis's.
const COLS = Object.freeze([1, 3, 0, 2]), ROWS = Object.freeze([0, 2, 1, 3]);

/** @param {Side} g */
const size = (g) => g.to - g.from;

/**
 * Gaps of at least one cell, and finite, from a to its nearest neighbours before and after it on the axis, among the
 * areas (all but the one at `skip`) that share some of its cross span. lo and hi are the shared cross span.
 * @param {Area} a @param {Area[]} others @param {number} skip @param {readonly number[]} ax @returns {Side[]}
 */
function sideGaps(a, others, skip, ax) {
  const s = ax[0], e = ax[1], cs = ax[2], ce = ax[3];
  /** @type {Side | null} */ let before = null;
  /** @type {Side | null} */ let after = null;
  for (let i = 0; i < others.length; i += 1) {
    if (i === skip) continue;
    const o = others[i];
    const lo = Math.max(a[cs], o[cs]), hi = Math.min(a[ce], o[ce]);
    if (lo >= hi) continue;
    if (o[e] <= a[s] && (before === null || o[e] > before.from)) before = { from: o[e], to: a[s], lo, hi };
    if (o[s] >= a[e] && (after === null || o[s] < after.to)) after = { from: a[e], to: o[s], lo, hi };
  }
  /** @type {Side[]} */ const out = [];
  if (before !== null && Number.isFinite(size(before)) && size(before) >= 1) put(out, out.length, before);
  if (after !== null && Number.isFinite(size(after)) && size(after) >= 1) put(out, out.length, after);
  return out;
}

/** @param {Area} target @param {Area[]} others @param {'cols' | 'rows'} axis @returns {Mark[]} */
function marksOn(target, others, axis) {
  const ax = axis === 'cols' ? COLS : ROWS;
  const mine = sideGaps(target, others, -1, ax);
  /** @type {Mark[]} */ const out = [];
  /** @param {Side} g */
  const add = (g) => {
    for (let i = 0; i < out.length; i += 1) {
      if (out[i].from === g.from && out[i].to === g.to && out[i].lo === g.lo) return;
    }
    put(out, out.length, { axis, from: g.from, to: g.to, n: size(g), lo: g.lo, hi: g.hi });
  };
  if (mine.length === 2 && size(mine[0]) === size(mine[1])) {
    add(mine[0]);
    add(mine[1]);
  }
  // A gap between two other areas, each with its nearest neighbour after it.
  /** @type {Side[]} */ const pairs = [];
  for (let k = 0; k < others.length; k += 1) {
    const found = sideGaps(others[k], others, k, ax);
    for (let j = 0; j < found.length; j += 1) {
      if (found[j].from === others[k][ax[1]]) put(pairs, pairs.length, found[j]);
    }
  }
  for (let i = 0; i < mine.length; i += 1) {
    for (let j = 0; j < pairs.length; j += 1) {
      if (size(pairs[j]) !== size(mine[i])) continue;
      add(mine[i]);
      add(pairs[j]);
      break;
    }
  }
  return out;
}

/**
 * The gaps to mark on one axis while target is held among the other areas: a gap from the target to a neighbour that
 * equals the gap on its other side (both are marked), or one that equals a gap between two other areas (both marked).
 * Each mark is { axis, from, to, n } in grid lines and cells, with lo and hi its cross span. Marks only, nothing snaps.
 * An axis other than 'cols' or 'rows', a target that is no area or others that are no list mark nothing; an item of
 * others that is no area is passed over.
 * @param {Area} target
 * @param {Area[]} others
 * @param {'cols' | 'rows'} axis
 * @returns {Mark[]}
 */
export function equalGaps(target, others, axis) {
  if (axis !== 'cols' && axis !== 'rows') return [];
  const a = areaOf(target), list = a === undefined ? null : areasOf(others);
  return list === null ? [] : marksOn(a, list, axis);
}

/**
 * Both axes' marks for target among the other areas, columns first; others is read once for both.
 * @param {Area} target
 * @param {Area[]} others
 * @returns {Mark[]}
 */
export function spacingMarks(target, others) {
  /** @type {Mark[]} */ const out = [];
  const a = areaOf(target), list = a === undefined ? null : areasOf(others);
  if (list === null) return out;
  const cols = marksOn(a, list, 'cols'), rows = marksOn(a, list, 'rows');
  for (let i = 0; i < cols.length; i += 1) put(out, out.length, cols[i]);
  for (let i = 0; i < rows.length; i += 1) put(out, out.length, rows[i]);
  return out;
}
