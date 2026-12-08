// Translate a selection as one rectangle on the grid, then drop it as one Seam 2 batch.
import { snapColumn, snapRow } from '../../geometry/snap.js';
import { isPinned, readingOrder, validateSection } from '../../model/place.js';
import { dragAxis } from './drag-axis.js';
import { boxOf } from './drop.js';

/** @typedef {import('../../model/types.js').Section} Section */
/** @typedef {import('../../model/types.js').Place} Place */
/** @typedef {import('../../model/types.js').Area} Area */
/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {import('../../ops/place.js').PlaceOp} PlaceOp */
/** @typedef {import('./move.js').Pointer} Pointer */
/** @typedef {{ id: string, offset: Area }} Member */
/**
 * @typedef {Readonly<ReturnType<typeof preview> & { section: string, frame: string, cols: number, grid: Snapshot,
 *   orig: Area, x0: number, y0: number, axis: ReturnType<typeof dragAxis>, derived?: Record<string, Place> }>}
 *   GroupMoveState
 */

/** Freezes a detached snapshot and skips any already frozen parts shared by the next gesture state. */
function freeze(/** @type {object} */ value) {
  Object.freeze(value);
  for (const part of Object.values(value)) {
    if (part && typeof part === 'object' && !Object.isFrozen(part)) freeze(part);
  }
}

/** @param {Area} area @param {number} rows @param {number} cols @returns {Area} */
const translate = ([r0, c0, r1, c1], rows, cols) => [r0 + rows, c0 + cols, r1 + rows, c1 + cols];

/** @param {Snapshot} grid @param {Area} target @param {Member[]} members */
function preview(grid, target, members) {
  const [top, left] = target;
  return { target, ghost: boxOf(grid, target), members: members.map(({ id, offset }) => {
    const target = translate(offset, top, left);
    return { id, offset, target, ghost: boxOf(grid, target) };
  }) };
}

/**
 * Captures the selection in reading order. The union starts on grid lines, so pointer travel is measured from
 * the press and applied to those snapped edges. For an unpinned frame pass the places resolved by the view.
 * @param {Section} section @param {string} frameName @param {readonly string[]} ids
 * @param {Pointer} point @param {Snapshot} grid @param {{ derived?: Record<string, Place> }} [options]
 * @returns {GroupMoveState | null}
 */
export function startGroupMove(section, frameName, ids, point, grid, { derived } = {}) {
  const frame = section?.layout?.frames?.[frameName];
  const pending = new Set(ids);
  if (!frame || !pending.size || pending.size !== ids.length || !Array.isArray(section.blocks)) return null;
  const { cols } = frame;
  if (!Number.isInteger(cols) || cols < 1 || cols > grid.colStart.length || cols > grid.colEnd.length
    || !Number.isFinite(grid.pitch) || grid.pitch <= 0 || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return null;
  }
  const pinned = isPinned(frame);
  const places = pinned ? frame.places : derived;
  if (!places || typeof places !== 'object' || Array.isArray(places)) return null;
  /** @type {[string, Place][]} */
  const entries = readingOrder(section).filter((id) => pending.delete(id))
    .map((id) => [id, Object.hasOwn(places, id) ? places[id] : undefined]);
  if (pending.size || entries.some(([, place]) => !Array.isArray(place?.area) || [...place.area].includes(undefined))) {
    return null;
  }
  // Pinning writes the entire derived map, so validate it as well as the selected places used for a pinned frame.
  const nextFrame = { ...frame, places: pinned ? Object.fromEntries(entries) : places };
  const layout = { ...section.layout, frames: { [frameName]: nextFrame } };
  const placePath = `layout.frames.${frameName}.places`;
  if (validateSection({ ...section, layout }).some(({ path }) => path.startsWith(placePath))) return null;
  /** @type {Area} */
  const orig = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [, { area: [top, left, bottom, right] }] of entries) {
    orig[0] = Math.min(orig[0], top);
    orig[1] = Math.min(orig[1], left);
    orig[2] = Math.max(orig[2], bottom);
    orig[3] = Math.max(orig[3], right);
  }
  const members = entries.map(([id, { area }]) => ({ id, offset: translate(area, -orig[0], -orig[1]) }));
  const m = structuredClone(grid);
  /** @type {GroupMoveState} */
  const state = { section: section.id, frame: frameName, cols, grid: m, orig, x0: point.x, y0: point.y, axis: null,
    ...preview(m, orig, members), ...(!pinned && { derived: structuredClone(places) }) };
  freeze(state);
  return state;
}

/** @param {GroupMoveState} state @param {Pointer} point @returns {GroupMoveState} */
export function updateGroupMove(state, point) {
  const { cols, grid, orig, members, x0, y0 } = state;
  const dx = point.x - x0, dy = point.y - y0;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return state;
  const axis = dragAxis(dx, dy, !!point.shift);
  const [top, left, , right] = orig;
  const width = right - left;
  // The leading edge snaps, with both edges bounded by the span of the original selection.
  let col = left;
  if (axis !== 'cols' && dx > 0) col = snapColumn(grid, right, dx, 1 + width, cols + 1) - width;
  if (axis !== 'cols' && dx < 0) col = snapColumn(grid, left, dx, 1, cols + 1 - width);
  const row = axis === 'rows' ? top : Math.max(1, snapRow(grid, top, dy));
  const next = { ...state, ...preview(grid, translate(orig, row - top, col - left), members), axis };
  freeze(next);
  return next;
}

/** @param {GroupMoveState} state @returns {PlaceOp[]} */
export function dropGroupOps({ section, frame, orig, target, members, derived }) {
  if (orig[0] === target[0] && orig[1] === target[1]) return [];
  /** @type {PlaceOp[]} */
  const ops = members.map(({ id, target }) => ({ op: 'place', section, frame, id, area: [...target] }));
  if (derived) ops[0].derived = structuredClone(derived);
  return ops;
}
