// Selection planners: ranges, filters, the marquee and the bulk move, align, layer and compact steps, as seam 2 ops.
// Each public call makes one reader (selection-read.js) that reads its section, frames, places, ids, rectangle, delta
// and options once, as own data, with built-ins taken at load: no getter, setter, trap, planted prototype member or
// replaced Array, Set, Math or Number member decides an answer, and lists are walked by index, never iterated. What
// cannot be read is no data, and a call past its budget or depth returns its empty answer: these planners never throw.
import { fieldPath } from '../model/binding.js';
import {
  MAX_SAFE, addTo, append, has, isFinite, isInteger, isSafe, max, min, newSet, round, selectionReader, take,
} from './selection-read.js';
import {
  areaOf, blocksOf, find, framePlaces, groupOf, idsOf, orderOf, placeBatch, placeOf, placeOp, planGroup, tuple,
} from './selection-group.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {import('./selection-group.js').Member} Member */
/** @typedef {{ role?: string, fieldBound?: boolean, field?: string }} Filters */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */
/** @typedef {FrameOptions & { readOnly?: boolean }} BulkOptions */
/** @typedef {readonly [number, number]} Delta Row and column steps. */

const EDGE_INDEX = /** @type {Record<string, number>} */ ({ __proto__: null, top: 0, left: 1, bottom: 2, right: 3 });

/**
 * The inclusive range between two children, in authored order in either direction.
 * A missing endpoint leaves the range empty.
 * @param {Section} section @param {string} anchor @param {string} focus
 * @returns {string[]}
 */
export function selectRange(section, anchor, focus) {
  const r = selectionReader();
  return r.guarded(() => {
    const order = orderOf(r, section), start = find(order, anchor), end = find(order, focus), out = [];
    if (start < 0 || end < 0) return out;
    for (let i = min(start, end); i <= max(start, end); i++) append(out, order[i]);
    return out;
  }, []);
}

/**
 * Filters selected children in authored order. A bound block has a valid binding path, even with no live value.
 * Role and exact field matches are case-sensitive. All supplied filters must match.
 * @param {Section} section @param {readonly string[]} ids @param {Filters} [filters]
 * @returns {string[]}
 */
export function filterSelection(section, ids, filters) {
  const r = selectionReader();
  return r.guarded(() => {
    const given = r.record(filters, 0), role = given.role, fieldBound = given.fieldBound, field = given.field;
    const selected = newSet(), wanted = idsOf(r, ids), blocks = blocksOf(r, section), out = [];
    for (let i = 0; i < wanted.length; i++) addTo(selected, wanted[i]);
    for (let i = 0; i < blocks.length; i++) {
      const block = blocks[i];
      if (!take(selected, block.id) || (role !== undefined && block.role !== role)) continue;
      if (fieldBound !== undefined || field !== undefined) {
        const path = r.record(block.binding, 3).field, bound = fieldPath(path) !== undefined;
        if ((fieldBound !== undefined && fieldBound !== bound) || (field !== undefined && !(bound && path === field))) {
          continue;
        }
      }
      append(out, block.id);
    }
    return /** @type {string[]} */ (out);
  }, []);
}

/**
 * Hits children whose placed areas overlap the marquee with positive width and height. Coordinates are grid
 * lines on the selected frame (lines 1 through 25 on Web wide), in Area axis order and either drag direction.
 * @param {Section} section @param {string} frame @param {readonly [number, number, number, number]} rect
 * @param {FrameOptions} [options] @returns {string[]}
 */
export function selectInRect(section, frame, rect, options) {
  const r = selectionReader();
  return r.guarded(() => {
    const source = framePlaces(r, section, frame, r.record(options, 0).derived), box = tuple(r, rect, 4, 0), out = [];
    if (!source || !box) return out;
    for (let i = 0; i < 4; i++) if (!isFinite(box[i])) return out;
    const r0 = /** @type {number} */ (box[0]), c0 = /** @type {number} */ (box[1]);
    const r1 = /** @type {number} */ (box[2]), c1 = /** @type {number} */ (box[3]);
    const top = min(r0, r1), bottom = max(r0, r1), left = min(c0, c1), right = max(c0, c1);
    const order = orderOf(r, section);
    for (let i = 0; i < order.length; i++) {
      const area = areaOf(r, source, order[i]);
      if (area && max(top, area[0]) < min(bottom, area[2]) && max(left, area[1]) < min(right, area[3])) {
        append(out, order[i]);
      }
    }
    return /** @type {string[]} */ (out);
  }, []);
}

/**
 * Move by one shared integer delta clamped to the frame, preserving sizes and spacing.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {Delta} delta @param {BulkOptions} [options] @returns {PlaceOp[]}
 */
export function planBulkMove(section, frame, ids, delta, options) {
  return planGroup(section, frame, ids, options, (r, group) => {
    const step = tuple(r, delta, 2, 0);
    const rows = step ? step[0] : undefined, cols = step ? step[1] : undefined;
    if (!isSafe(rows) || !isSafe(cols)) return [];
    const bounds = group.bounds;
    const rowStep = min(max(rows, 1 - bounds[0]), MAX_SAFE - bounds[2]);
    const colStep = min(max(cols, 1 - bounds[1]), group.lastColumn - bounds[3]);
    return placeBatch(r, group, group.members, () => [rowStep, colStep]);
  });
}

/**
 * Align to the selection's outer edge, preserving spans and cross-axis positions.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {'top' | 'left' | 'bottom' | 'right'} edge @param {BulkOptions} [options] @returns {PlaceOp[]}
 */
export function planBulkAlign(section, frame, ids, edge, options) {
  if (typeof edge !== 'string' || !has(EDGE_INDEX, edge)) return [];
  const index = EDGE_INDEX[edge];
  return planGroup(section, frame, ids, options, (r, group) => {
    const target = group.bounds[index];
    return placeBatch(r, group, group.members, (area) => {
      const step = target - area[index];
      return index % 2 ? [0, step] : [step, 0];
    });
  });
}

/** Center the selection's boxes between its outer top and bottom lines.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids @param {BulkOptions} [options]
 * @returns {PlaceOp[]} */
export function planAlignMiddle(section, frame, ids, options) {
  return planGroup(section, frame, ids, options, (r, group) => {
    const top = group.bounds[0], bottom = group.bounds[2];
    return placeBatch(r, group, group.members, (area) => [round(((top - area[0]) + (bottom - area[2])) / 2), 0]);
  });
}

/** @typedef {{ id: string, area: number[], index: number, z: unknown }} Layer */

/**
 * Swap one pair in paint order without reordering the children. Equal z paints in source order.
 * @param {Section} section @param {string} frame @param {string} id @param {string} direction
 * @returns {PlaceOp[]}
 */
export function planLayerStep(section, frame, id, direction) {
  if (direction !== 'forward' && direction !== 'backward') return [];
  const r = selectionReader();
  return r.guarded(() => {
    const source = framePlaces(r, section, frame, undefined);
    const group = source && groupOf(r, section, frame, source.keys, r.record(undefined, 0));
    if (!group) return [];
    /** @type {Layer[]} */ const found = [];
    for (let i = 0; i < group.members.length; i++) {
      const member = group.members[i], z = placeOf(r, group, member.id).z ?? 0;
      if (!isInteger(z)) return [];
      append(found, /** @type {Layer} */ ({ __proto__: null, id: member.id, area: member.area, index: i, z }));
    }
    const layers = r.sorted(found, (a, b) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.index - b.index));
    const from = find(layerIds(layers), id), to = from + (direction === 'forward' ? 1 : -1);
    if (from < 0 || to < 0 || to >= layers.length) return [];
    /** @type {number[]} */ const slots = [];
    for (let i = 0; i < layers.length; i++) append(slots, /** @type {number} */ (layers[i].z));
    const moved = layers[from];
    layers[from] = layers[to];
    layers[to] = moved;
    // Keep each slot's z unless a tie would paint the new occupants in the wrong order.
    for (let i = 1; i < layers.length; i++) {
      slots[i] = max(slots[i], slots[i - 1] + (layers[i - 1].index > layers[i].index ? 1 : 0));
    }
    let overflow = false;
    for (let i = 0; i < layers.length; i++) if (!isSafe(layers[i].z) || !isSafe(slots[i])) overflow = true;
    /** @type {PlaceOp[]} */ const ops = [];
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i], z = overflow ? i : slots[i], area = layer.area;
      if (z === layer.z) continue;
      append(ops, placeOp(group.section, group.frame, layer.id, [area[0], area[1], area[2], area[3]], z));
    }
    return ops;
  }, []);
}

/** @param {{ id: string }[]} list */
function layerIds(list) {
  /** @type {string[]} */ const ids = [];
  for (let i = 0; i < list.length; i++) append(ids, list[i].id);
  return ids;
}

/** Swap one block with its neighbour in the compact stack, keeping the gap between them.
 * @param {Section} section @param {string} id @param {string} direction @returns {PlaceOp[]} */
export function planCompactStep(section, id, direction) {
  if (direction !== 'up' && direction !== 'down') return [];
  const r = selectionReader();
  return r.guarded(() => {
    const source = framePlaces(r, section, 'compact', undefined);
    const group = source && groupOf(r, section, 'compact', source.keys, r.record(undefined, 0));
    if (!group) return [];
    const stack = r.sorted(group.members, (a, b) => a.area[0] - b.area[0]);
    const index = find(layerIds(stack), id), start = direction === 'up' ? index - 1 : index;
    if (start < 0 || start + 1 >= stack.length) return [];
    const upper = stack[start], lower = stack[start + 1];
    if (upper.area[2] > lower.area[0]) return [];
    return placeBatch(r, group, [upper, lower], (area) => [
      area === upper.area ? lower.area[2] - upper.area[2] : upper.area[0] - lower.area[0], 0,
    ]);
  }, []);
}
