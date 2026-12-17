import { fieldPath, isRecord } from '../model/binding.js';
import { copyOwn, ownList, ownRecord } from '../model/own-data.js';
import { frameAt, isPinned } from '../model/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./place.js').PlaceOp} PlaceOp */
/** @typedef {{ role?: string, fieldBound?: boolean, field?: string }} Filters */
/** @typedef {{ derived?: Record<string, Place> }} FrameOptions */
/** @typedef {FrameOptions & { readOnly?: boolean }} BulkOptions */
/** @typedef {readonly [number, number]} Delta Row and column steps. */

const EDGE_INDEX = { top: 0, left: 1, bottom: 2, right: 3 };

/** Exactly `size` own items, at length `size`, or none. @param {unknown} list @param {number} size */
function tuple(list, size) {
  const { length, items } = ownList(list);
  if (length === size && items.length === size) return items;
}

/** A list's own string ids; any other id is none. @param {unknown} ids @returns {string[]} */
const idsOf = (ids) => ownList(ids).items.filter((id) => typeof id === 'string');

/** The reading order (src/model/place.js) under the same reads. @param {unknown} section */
const orderOf = (section) => idsOf(ownList(ownRecord(section).blocks).items.map((block) => ownRecord(block).id));

/**
 * The inclusive range between two children, in authored order in either direction.
 * A missing endpoint leaves the range empty.
 * @param {Section} section @param {string} anchor @param {string} focus
 * @returns {string[]}
 */
export function selectRange(section, anchor, focus) {
  const order = orderOf(section);
  const start = order.indexOf(anchor);
  const end = order.indexOf(focus);
  return start < 0 || end < 0 ? [] : order.slice(Math.min(start, end), Math.max(start, end) + 1);
}

/**
 * Filters selected children in authored order. A bound block has a valid binding path, even with no live value.
 * Role and exact field matches are case-sensitive. All supplied filters must match.
 * @param {Section} section @param {readonly string[]} ids @param {Filters} [filters]
 * @returns {string[]}
 */
export function filterSelection(section, ids, filters) {
  const { role, fieldBound, field } = ownRecord(filters);
  const selected = new Set(idsOf(ids));
  return ownList(ownRecord(section).blocks).items.map((block) => ownRecord(block)).filter((block) => {
    if (!selected.delete(block.id) || (role !== undefined && block.role !== role)) return false;
    if (fieldBound === undefined && field === undefined) return true;
    const path = ownRecord(block.binding).field;
    const bound = fieldPath(path) !== undefined;
    return (fieldBound === undefined || fieldBound === bound) && (field === undefined || (bound && path === field));
  }).map(({ id }) => id);
}

/** @param {Section} section @param {string} frame @param {FrameOptions['derived']} [derived] */
function framePlaces(section, frame, derived) {
  if (typeof frame !== 'string') return null;
  const stored = ownRecord(frameAt(section, frame)), cols = stored.cols, pinned = isPinned(stored);
  if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(cols + 1) || cols < 1) return null;
  if (!pinned && !isRecord(derived)) return null;
  const places = ownRecord(pinned ? stored.places : derived);
  return { places, lastColumn: cols + 1, pinWith: pinned ? undefined : places };
}

/** @param {Record<string, Place>} places @param {string} id @param {number} lastColumn */
function areaOf(places, id, lastColumn) {
  const area = tuple(ownRecord(places[id]).area, 4);
  if (!area) return;
  const [top, left, bottom, right] = /** @type {number[]} */ (area);
  if (area.every(Number.isSafeInteger) && top >= 1 && left >= 1 &&
      top < bottom && left < right && right <= lastColumn) return /** @type {Area} */ (area);
}

/**
 * Hits children whose placed areas overlap the marquee with positive width and height. Coordinates are grid
 * lines on the selected frame (lines 1 through 25 on Web wide), in Area axis order and either drag direction.
 * @param {Section} section @param {string} frame @param {readonly [number, number, number, number]} rect
 * @param {FrameOptions} [options] @returns {string[]}
 */
export function selectInRect(section, frame, rect, options) {
  const source = framePlaces(section, frame, ownRecord(options).derived);
  const [r0, c0, r1, c1] = /** @type {number[]} */ (tuple(rect, 4) ?? []);
  if (!source || ![r0, c0, r1, c1].every(Number.isFinite)) return [];
  const top = Math.min(r0, r1), bottom = Math.max(r0, r1);
  const left = Math.min(c0, c1), right = Math.max(c0, c1);
  return orderOf(section).filter((id) => {
    const area = areaOf(source.places, id, source.lastColumn);
    return area && Math.max(top, area[0]) < Math.min(bottom, area[2]) &&
      Math.max(left, area[1]) < Math.min(right, area[3]);
  });
}

/**
 * Resolve every selected child before editing. Unknown or unplaced members make the whole batch empty.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids @param {BulkOptions} options
 */
function groupOf(section, frame, ids, options) {
  const { derived, readOnly } = ownRecord(options), selected = idsOf(ids);
  if (readOnly || !selected.length) return null;
  const source = framePlaces(section, frame, derived);
  if (!source) return null;
  const pending = new Set(selected);
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  /** @type {{ id: string, area: Area }[]} */
  const members = [];
  for (const id of orderOf(section)) {
    if (!pending.delete(id)) continue;
    const area = areaOf(source.places, id, source.lastColumn);
    if (!area) return null;
    members.push({ id, area });
    bounds[0] = Math.min(bounds[0], area[0]);
    bounds[1] = Math.min(bounds[1], area[1]);
    bounds[2] = Math.max(bounds[2], area[2]);
    bounds[3] = Math.max(bounds[3], area[3]);
  }
  return pending.size ? null : { ...source, section: ownRecord(section).id, frame, members, bounds };
}

/**
 * One array of seam 2 ops per gesture (UNDO-1). The first changed member pins a derived frame with all its boxes.
 * @param {NonNullable<ReturnType<typeof groupOf>>} group @param {(area: Area) => Delta} deltaFor
 * @returns {PlaceOp[]}
 */
function placeBatch({ section, frame, members, pinWith }, deltaFor) {
  /** @type {PlaceOp[]} */
  const ops = [];
  for (const { id, area } of members) {
    const [rows, cols] = deltaFor(area);
    if (!rows && !cols) continue;
    const [top, left, bottom, right] = area;
    ops.push({ op: 'place', section, frame, id, area: [top + rows, left + cols, bottom + rows, right + cols] });
  }
  if (ops.length && pinWith) ops[0].derived = copyOwn(pinWith);
  return ops;
}

/**
 * Move by one shared integer delta clamped to the frame, preserving sizes and spacing.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {Delta} delta @param {BulkOptions} [options] @returns {PlaceOp[]}
 */
export function planBulkMove(section, frame, ids, delta, options) {
  const [rows, cols] = /** @type {number[]} */ (tuple(delta, 2) ?? []);
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols)) return [];
  const group = groupOf(section, frame, ids, options);
  if (!group) return [];
  const [top, left, bottom, right] = group.bounds;
  const rowStep = Math.min(Math.max(rows, 1 - top), Number.MAX_SAFE_INTEGER - bottom);
  const colStep = Math.min(Math.max(cols, 1 - left), group.lastColumn - right);
  return placeBatch(group, () => [rowStep, colStep]);
}

/**
 * Align to the selection's outer edge, preserving spans and cross-axis positions.
 * @param {Section} section @param {string} frame @param {readonly string[]} ids
 * @param {keyof typeof EDGE_INDEX} edge @param {BulkOptions} [options] @returns {PlaceOp[]}
 */
export function planBulkAlign(section, frame, ids, edge, options) {
  if (typeof edge !== 'string' || !Object.hasOwn(EDGE_INDEX, edge)) return [];
  const group = groupOf(section, frame, ids, options);
  if (!group) return [];
  const index = EDGE_INDEX[edge];
  const target = group.bounds[index];
  return placeBatch(group, (area) => {
    const step = target - area[index];
    return index % 2 ? [0, step] : [step, 0];
  });
}

export function planAlignMiddle(section, frame, ids, options) {
  const group = groupOf(section, frame, ids, options);
  if (!group) return [];
  const [top, , bottom] = group.bounds;
  return placeBatch(group, (area) => [Math.round(((top - area[0]) + (bottom - area[2])) / 2), 0]);
}

/**
 * Swap one pair in paint order without reordering the children. Equal z paints in source order.
 * @param {Section} section @param {string} frame @param {string} id @param {string} direction
 * @returns {PlaceOp[]}
 */
export function planLayerStep(section, frame, id, direction) {
  const source = framePlaces(section, frame);
  if (!source || !['forward', 'backward'].includes(direction)) return [];
  const group = groupOf(section, frame, Object.keys(source.places), {});
  if (!group) return [];
  const { places } = group;
  const layers = group.members.map(({ id, area }, index) => ({ id, area, index, z: ownRecord(places[id]).z ?? 0 }));
  if (layers.some(({ z }) => !Number.isInteger(z))) return [];
  layers.sort((a, b) => (a.z < b.z ? -1 : a.z > b.z ? 1 : a.index - b.index));
  const from = layers.findIndex((layer) => layer.id === id);
  const to = from + (direction === 'forward' ? 1 : -1);
  if (from < 0 || to < 0 || to >= layers.length) return [];
  const slots = layers.map(({ z }) => z);
  [layers[from], layers[to]] = [layers[to], layers[from]];
  // Keep each slot's z unless a tie would paint the new occupants in the wrong order.
  for (let i = 1; i < layers.length; i++) {
    const gap = Number(layers[i - 1].index > layers[i].index);
    slots[i] = Math.max(slots[i], slots[i - 1] + gap);
  }
  const overflow = layers.some(({ z }) => !Number.isSafeInteger(z)) || slots.some((z) => !Number.isSafeInteger(z));
  /** @type {PlaceOp[]} */
  const ops = [];
  layers.forEach((layer, i) => {
    const z = overflow ? i : slots[i];
    if (z !== layer.z) ops.push({ op: 'place', section: group.section, frame, id: layer.id, area: [...layer.area], z });
  });
  return ops;
}

export function planCompactStep(section, id, direction) {
  const source = framePlaces(section, 'compact');
  if (!source || !['up', 'down'].includes(direction)) return [];
  const group = groupOf(section, 'compact', Object.keys(source.places), {});
  if (!group) return [];
  const stack = group.members.sort((first, second) => first.area[0] - second.area[0]);
  const index = stack.findIndex((member) => member.id === id);
  const start = direction === 'up' ? index - 1 : index;
  if (start < 0 || start + 1 >= stack.length) return [];
  const [upper, lower] = stack.slice(start, start + 2);
  if (upper.area[2] > lower.area[0]) return [];
  return placeBatch({ ...group, members: [upper, lower] }, (area) => [
    area === upper.area ? lower.area[2] - upper.area[2] : upper.area[0] - lower.area[0], 0,
  ]);
}
