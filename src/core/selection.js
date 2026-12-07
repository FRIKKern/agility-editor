// Selection and group arrangement for one section. Areas use 1-based grid lines with exclusive ends.
import { readingOrder } from '../model/place.js';
import { boxOf } from './gesture/drop.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('./gesture/drop.js').Box} Box */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */
/** @typedef {[number, number]} Delta row and column steps */

const EDGE_INDEX = { top: 0, left: 1, bottom: 2, right: 3 };

/**
 * Toggles a child id and returns the new selection in section reading order.
 * @param {Section} section @param {readonly string[]} ids @param {string} id
 * @returns {string[]}
 */
export function toggleSelection(section, ids, id) {
  const selected = new Set(ids);
  if (!selected.delete(id)) selected.add(id);
  return readingOrder(section).filter((child) => selected.has(child));
}

/** @param {Box} box @returns {Area} Rectangle edges in the same axis order as an Area. */
function boxEdges({ x, y, width, height }) {
  return [y, x, y + height, x + width];
}

/**
 * Finds placed children with positive overlap on both axes, in reading order. Either drag direction works.
 * Pixel boxes require a snapshot: x uses its column offsets and y is relative to the grid top.
 * @param {Section} section @param {string} frame @param {Area | Box} rect
 * @param {FrameOptions & { snapshot?: Snapshot }} [options]
 * @returns {string[]}
 */
export function selectInRect(section, frame, rect, { derived, snapshot } = {}) {
  const f = section?.layout?.frames?.[frame];
  const places = f && (f.places ?? derived);
  const pixels = !Array.isArray(rect);
  if (!places || (pixels && !snapshot)) return [];
  const [y0, x0, y1, x1] = pixels ? boxEdges(rect) : rect;
  const top = Math.min(y0, y1), left = Math.min(x0, x1);
  const bottom = Math.max(y0, y1), right = Math.max(x0, x1);
  return readingOrder(section).filter((id) => {
    const area = places[id]?.area;
    if (!area) return false;
    const [r0, c0, r1, c1] = pixels ? boxEdges(boxOf(snapshot, area)) : area;
    return Math.max(top, r0) < Math.min(bottom, r1) && Math.max(left, c0) < Math.min(right, c1);
  });
}

/**
 * Resolves the whole group in reading order. If a member has no place in this frame, there is no group to arrange.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {FrameOptions['derived']} [derived]
 */
function groupOf(section, frame, ids, derived) {
  const f = section?.layout?.frames?.[frame];
  const places = f && (f.places ?? derived);
  if (!places || !ids.length) return null;
  const pending = new Set(ids);
  /** @type {{ id: string, area: Area }[]} */
  const members = [];
  /** @type {Area} */
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const id of readingOrder(section)) {
    if (!pending.delete(id)) continue;
    const area = places[id]?.area;
    if (!area) return null;
    members.push({ id, area });
    bounds[0] = Math.min(bounds[0], area[0]);
    bounds[1] = Math.min(bounds[1], area[1]);
    bounds[2] = Math.max(bounds[2], area[2]);
    bounds[3] = Math.max(bounds[3], area[3]);
  }
  if (pending.size) return null;
  return { members, bounds, cols: f.cols, section: section.id, frame, derived: f.places ? undefined : derived };
}

/**
 * Grid lines enclosing the selection, or null if the group is empty or a member has no place.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids @param {FrameOptions} [options]
 * @returns {Area | null}
 */
export function groupBounds(section, frame, ids, { derived } = {}) {
  return groupOf(section, frame, ids, derived)?.bounds ?? null;
}

/**
 * Makes a batch for one history gesture. Only its first op needs the boxes that pin a derived frame.
 * @param {NonNullable<ReturnType<typeof groupOf>>} group @param {(area: Area) => Delta} deltaFor
 * @returns {PlaceOp[]}
 */
function placeBatch({ members, section, frame, derived }, deltaFor) {
  /** @type {PlaceOp[]} */
  const ops = [];
  for (const { id, area } of members) {
    const [dr, dc] = deltaFor(area);
    if (!dr && !dc) continue;
    const [r0, c0, r1, c1] = area;
    ops.push({ op: 'place', section, frame, id, area: [r0 + dr, c0 + dc, r1 + dr, c1 + dc] });
  }
  if (ops.length && derived) ops[0].derived = structuredClone(derived);
  return ops;
}

/**
 * Clamps one integer delta against the group's bounds and moves every member by that delta.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {Delta} delta @param {FrameOptions} [options]
 * @returns {PlaceOp[]}
 */
export function planGroupMove(section, frame, ids, [rows, cols], { derived } = {}) {
  if (!Number.isInteger(rows) || !Number.isInteger(cols)) return [];
  const group = groupOf(section, frame, ids, derived);
  if (!group) return [];
  const [top, left, , right] = group.bounds;
  const dr = Math.max(rows, 1 - top);
  const dc = Math.min(Math.max(cols, 1 - left), group.cols + 1 - right);
  return placeBatch(group, () => [dr, dc]);
}

/**
 * Moves each member's named edge to the original group edge, keeping its size and cross-axis position.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {keyof typeof EDGE_INDEX} edge @param {FrameOptions} [options]
 * @returns {PlaceOp[]}
 */
export function planGroupAlign(section, frame, ids, edge, { derived } = {}) {
  if (!Object.hasOwn(EDGE_INDEX, edge)) return [];
  const group = groupOf(section, frame, ids, derived);
  if (!group) return [];
  const index = EDGE_INDEX[edge];
  const target = group.bounds[index];
  const horizontal = edge === 'left' || edge === 'right';
  return placeBatch(group, (area) => {
    const step = target - area[index];
    return horizontal ? [0, step] : [step, 0];
  });
}
