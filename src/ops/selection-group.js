// The reads selection-ops.js plans on, all through the call's one reader (selection-read.js): a section's blocks and
// reading order, a frame's columns and places, a block's area, the group a bulk edit resolves before it plans, and the
// place ops it emits. Every value is read as own data once per call; lists are walked by index and grown by
// definition, so no getter, trap, planted prototype member or replaced Array or Set member decides a group.
import { COMPACT_COLS } from '../model/place.js';
import { addTo, append, has, inSet, isSafe, max, min, newSet, put, selectionReader, take } from './selection-read.js';

/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {import('./selection-read.js').Reader} Reader */
/** @typedef {readonly [number, number]} Delta Row and column steps. */
/** @typedef {{ places: Record<string, unknown>, keys: string[], depth: number, lastColumn: number,
 *   pinWith: unknown }} Source */
/** @typedef {{ id: string, area: number[] }} Member */
/** @typedef {Source & { section: unknown, frame: string, members: Member[], bounds: number[] }} Group */

/** Exactly `size` own items, at length `size`, or none. @param {Reader} r @param {unknown} value @param {number} size
 * @param {number} depth @returns {unknown[] | undefined} */
export function tuple(r, value, size, depth) {
  const list = r.list(value, depth);
  if (list.length === size && list.items.length === size) return list.items;
}

/** A list's own string ids; any other id is none. @param {Reader} r @param {unknown} ids @returns {string[]} */
export function idsOf(r, ids) {
  const items = r.list(ids, 0).items, out = [];
  for (let i = 0; i < items.length; i++) if (typeof items[i] === 'string') append(out, items[i]);
  return /** @type {string[]} */ (out);
}

/** The section's blocks, as own records. @param {Reader} r @param {unknown} section */
export function blocksOf(r, section) {
  const items = r.list(r.record(section, 0).blocks, 1).items, out = [];
  for (let i = 0; i < items.length; i++) append(out, r.record(items[i], 2));
  return /** @type {Record<string, unknown>[]} */ (out);
}

/** The reading order (src/model/place.js) under the same reads. @param {Reader} r @param {unknown} section */
export function orderOf(r, section) {
  const blocks = blocksOf(r, section), out = [];
  for (let i = 0; i < blocks.length; i++) if (typeof blocks[i].id === 'string') append(out, blocks[i].id);
  return /** @type {string[]} */ (out);
}

/** The index of `id` in `list`, or -1. @param {readonly unknown[]} list @param {unknown} id */
export function find(list, id) {
  for (let i = 0; i < list.length; i++) if (list[i] === id) return i;
  return -1;
}

/** The frame's places, from its own pinned places or the caller's derived boxes, or null.
 * @param {Reader} r @param {unknown} section @param {unknown} frame @param {unknown} derived
 * @returns {Source | null} */
export function framePlaces(r, section, frame, derived) {
  if (typeof frame !== 'string') return null;
  const frames = r.record(r.record(r.record(section, 0).layout, 1).frames, 2);
  /** @type {Record<string, unknown>} */ let stored = r.record(undefined, 3);
  if (has(frames, frame)) stored = r.record(frames[frame], 3);
  else if (frame === 'compact' && has(frames, 'wide') && r.record(frames.wide, 3).ref === true) {
    stored = /** @type {Record<string, unknown>} */ ({ __proto__: null, cols: COMPACT_COLS });
  }
  const cols = stored.cols, held = stored.places;
  if (!isSafe(cols) || !isSafe(cols + 1) || cols < 1) return null;
  // A pinned frame's places are any object that is no list, as model/place.js's isPinned reads them.
  const pinned = held !== null && typeof held === 'object' && !r.list(held, 4).list;
  if (!pinned && !r.isRecord(derived, 1)) return null;
  const from = pinned ? held : derived, depth = pinned ? 4 : 1;
  return /** @type {Source} */ ({ __proto__: null, places: r.record(from, depth), keys: r.keys(from, depth), depth,
    lastColumn: cols + 1, pinWith: pinned ? undefined : derived });
}

/** A block's own place record in the frame. @param {Reader} r @param {Source} source @param {string} id */
export const placeOf = (r, source, id) =>
  r.record(has(source.places, id) ? source.places[id] : undefined, source.depth + 1);

/** A block's placed area, a fresh list of four safe grid lines inside the frame, or none.
 * @param {Reader} r @param {Source} source @param {string} id @returns {number[] | undefined} */
export function areaOf(r, source, id) {
  const area = tuple(r, placeOf(r, source, id).area, 4, source.depth + 2);
  if (!area) return;
  for (let i = 0; i < 4; i++) if (!isSafe(area[i])) return;
  const top = /** @type {number} */ (area[0]), left = /** @type {number} */ (area[1]);
  const bottom = /** @type {number} */ (area[2]), right = /** @type {number} */ (area[3]);
  if (top >= 1 && left >= 1 && top < bottom && left < right && right <= source.lastColumn) {
    return [top, left, bottom, right];
  }
}

/**
 * Resolve every selected child before editing. Unknown or unplaced members make the whole batch empty.
 * @param {Reader} r @param {unknown} section @param {unknown} frame @param {string[]} selected
 * @param {Record<string, unknown>} options @returns {Group | null}
 */
export function groupOf(r, section, frame, selected, options) {
  if (options.readOnly || !selected.length) return null;
  const source = framePlaces(r, section, frame, options.derived);
  if (!source) return null;
  const pending = newSet(), order = orderOf(r, section), bounds = [Infinity, Infinity, -Infinity, -Infinity];
  let left = 0;
  for (let i = 0; i < selected.length; i++) {
    if (!inSet(pending, selected[i])) { addTo(pending, selected[i]); left++; }
  }
  /** @type {Member[]} */ const members = [];
  for (let i = 0; i < order.length; i++) {
    const id = order[i];
    if (!take(pending, id)) continue;
    left--;
    const area = areaOf(r, source, id);
    if (!area) return null;
    append(members, /** @type {Member} */ ({ __proto__: null, id, area }));
    for (let k = 0; k < 4; k++) bounds[k] = k < 2 ? min(bounds[k], area[k]) : max(bounds[k], area[k]);
  }
  if (left) return null;
  return /** @type {Group} */ ({ __proto__: null, places: source.places, keys: source.keys, depth: source.depth,
    lastColumn: source.lastColumn, pinWith: source.pinWith, section: r.record(section, 0).id, frame, members, bounds });
}

/**
 * One array of seam 2 ops per gesture (UNDO-1). The first changed member pins a derived frame with all its boxes.
 * @param {Reader} r @param {Group} group @param {Member[]} members @param {(area: number[]) => Delta} deltaFor
 * @returns {PlaceOp[]}
 */
export function placeBatch(r, group, members, deltaFor) {
  /** @type {PlaceOp[]} */ const ops = [];
  for (let i = 0; i < members.length; i++) {
    const area = members[i].area, step = deltaFor(area), rows = step[0], cols = step[1];
    if (!rows && !cols) continue;
    append(ops, placeOp(group.section, group.frame, members[i].id,
      [area[0] + rows, area[1] + cols, area[2] + rows, area[3] + cols]));
  }
  if (ops.length && group.pinWith !== undefined) put(ops[0], 'derived', r.clone(group.pinWith, group.depth));
  return ops;
}

/** A place op, a plain record the caller owns. @param {unknown} section @param {string} frame @param {string} id
 * @param {number[]} area @param {number} [z] @returns {PlaceOp} */
export function placeOp(section, frame, id, area, z) {
  const op = /** @type {PlaceOp} */ (/** @type {unknown} */ ({ op: 'place', section, frame, id, area }));
  if (z !== undefined) put(op, 'z', z);
  return op;
}

/** Runs `plan` on the call's group for `ids` and the call's options, or returns no ops; a call past its budget or
 * depth returns no ops too. @param {unknown} section @param {unknown} frame @param {unknown} ids
 * @param {unknown} options @param {(r: Reader, group: Group) => PlaceOp[]} plan @returns {PlaceOp[]} */
export function planGroup(section, frame, ids, options, plan) {
  const r = selectionReader();
  return r.guarded(() => {
    const group = groupOf(r, section, frame, idsOf(r, ids), r.record(options, 0));
    return group ? plan(r, group) : [];
  }, []);
}
