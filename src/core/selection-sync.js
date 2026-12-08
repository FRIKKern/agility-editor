import { fieldPath } from '../model/binding.js';
import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @import {Tier1SurfaceId as Surface, SurfaceIdInput} from '../model/surface-id.js' */
/** @typedef {Readonly<{ anchor: number, focus: number }>} Range UTF-16 offsets. */
/** @typedef {{ text?: string, binding?: { field: string } }} Slot */
/** @typedef {{ id: string, text?: string, slots?: Readonly<Record<string, Slot>> }} ProjectedBlock */
/** @typedef {Readonly<Partial<Record<SurfaceIdInput, { blocks: readonly ProjectedBlock[] } | null>>>} Projections */
/** @typedef {{ surface: SurfaceIdInput, revision: number, selected?: readonly string[], blockId?: string | null,
 *   slot?: string | null, range?: Range | null }} SelectionEvent */
/** @typedef {Readonly<{ slot: string, path: string }>} Field */
/** @typedef {Field & { text: string | undefined }} BoundSlot */
/** @typedef {{ id: string, text: string | undefined, slots: Map<string, BoundSlot>, slotOrder: string[] }} Block */
/** @typedef {Map<string, Block>} Blocks */
/** @typedef {{ order: string[], slots: string[], selected: Set<string>, blockId: string | undefined,
 *   field: BoundSlot | undefined, range: Range | null }} Origin */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });

/** @param {unknown} value @param {string} name */
function record(value, name) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${name} requires a plain record`);
  return value;
}

/** @param {object} value @param {string | number} key @returns {unknown} */
function own(value, key) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (entry && !Object.hasOwn(entry, 'value')) throw new TypeError(`${key} requires a data property`);
  return entry?.value;
}

/** @param {unknown} value @param {string} name @returns {unknown[]} */
function list(value, name) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype)
    throw new TypeError(`${name} requires an array`);
  const length = /** @type {number} */ (own(value, 'length'));
  const items = [];
  for (let i = 0; i < length; i++) {
    const item = own(value, i);
    if (item === undefined) throw new TypeError(`${name} requires a dense array`);
    items.push(item);
  }
  return items;
}

/** @param {unknown} value */
function idOf(value) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError('Expected a nonempty block ID');
  return value;
}

/** @param {unknown} value */
function pathOf(value) {
  const path = typeof value === 'string' && value.startsWith('doc.') ? value.slice(4) : value;
  const parts = fieldPath(path);
  if (!parts) throw new TypeError('Expected a safe Document Field path');
  return parts.join('.');
}

/** @param {object} value */
function textOf(value) {
  const text = own(value, 'text');
  if (text !== undefined && typeof text !== 'string') throw new TypeError('Projected text requires a string');
  return /** @type {string | undefined} */ (text);
}

/** @param {Projections} input */
function indexProjections(input) {
  const projections = record(input, 'Projections');
  /** @type {Map<Surface, Blocks>} */ const index = new Map();
  for (const surface of TIER1_SURFACE_IDS) {
    const canonical = own(projections, surface);
    const projection = canonical === undefined && surface === 'email' ? own(projections, 'mail') : canonical;
    if (projection == null) continue;
    /** @type {Blocks} */ const blocks = new Map();
    for (const value of list(own(record(projection, 'Projection'), 'blocks'), 'Blocks')) {
      const block = record(value, 'Block');
      const id = idOf(own(block, 'id'));
      if (blocks.has(id)) throw new TypeError('Projected block IDs must be unique');
      const slots = record(own(block, 'slots') ?? {}, 'Slots');
      const slotOrder = Object.getOwnPropertyNames(slots);
      /** @type {Map<string, BoundSlot>} */ const bound = new Map();
      for (const name of slotOrder) {
        const slot = record(own(slots, name), 'Slot');
        const binding = own(slot, 'binding');
        const text = textOf(slot);
        if (!fieldPath(name)) throw new TypeError('Expected a safe slot name');
        if (binding === undefined) continue;
        const path = pathOf(own(record(binding, 'Binding'), 'field'));
        bound.set(name, { slot: name, path, text });
      }
      blocks.set(id, { id, text: textOf(block), slots: bound, slotOrder });
    }
    index.set(surface, blocks);
  }
  return index;
}

/** @param {unknown} value @returns {Range | null} */
function readRange(value) {
  if (value == null) return null;
  const range = record(value, 'Range');
  const anchor = own(range, 'anchor'), focus = own(range, 'focus');
  if (typeof anchor !== 'number' || typeof focus !== 'number' || !Number.isFinite(anchor) || !Number.isFinite(focus))
    throw new TypeError('Range offsets must be finite numbers');
  return { anchor, focus };
}

/** @param {Range | null} range @param {string | undefined} text */
function clampRange(range, text) {
  if (!range || text === undefined) return null;
  const segments = GRAPHEMES.segment(text);
  const clamp = (offset) => {
    const at = Math.min(text.length, Math.max(0, Math.trunc(offset)));
    return segments.containing(at)?.index ?? at;
  };
  return Object.freeze({ anchor: clamp(range.anchor), focus: clamp(range.focus) });
}

/** @param {Blocks} blocks @param {object} event @returns {Origin} */
function capture(blocks, event) {
  const requested = own(event, 'blockId');
  const ids = new Set(list(own(event, 'selected') ?? [], 'Selection').map(idOf));
  const order = [...blocks.keys()];
  const selected = new Set(order.filter((id) => ids.has(id)));
  const block = requested == null ? blocks.get(selected.values().next().value) : blocks.get(idOf(requested));
  const slot = own(event, 'slot');
  if (slot != null && !fieldPath(slot)) throw new TypeError('Expected a safe slot name');
  const field = typeof slot === 'string' ? block?.slots.get(slot) : undefined;
  const range = clampRange(readRange(own(event, 'range')), slot == null ? block?.text : field?.text);
  if (block) selected.add(block.id);
  return { order, slots: block?.slotOrder ?? [], selected,
    blockId: block?.id ?? selected.values().next().value, field, range };
}

/** Prefer the preceding item at equal distance, then the first target item if the orders do not overlap.
 * @param {readonly string[]} order @param {string} id @param {Map<string, unknown> | Set<string>} choices
 * @returns {string | undefined}
 */
function nearest(order, id, choices) {
  if (choices.has(id)) return id;
  const at = order.indexOf(id);
  if (at >= 0 && choices.size) {
    for (let d = 1; d <= Math.max(at, order.length - 1 - at); d++) {
      if (choices.has(order[at - d])) return order[at - d];
      if (choices.has(order[at + d])) return order[at + d];
    }
  }
  return choices.keys().next().value;
}

/** @param {Blocks} blocks @param {Origin} origin */
function locateField(blocks, { field, blockId, order, slots }) {
  if (!field) return;
  /** @type {Map<string, BoundSlot>} */ const matches = new Map();
  /** @type {Blocks} */ const bound = new Map();
  for (const block of blocks.values()) {
    if (!block.slots.size) continue;
    bound.set(block.id, block);
    const sameSlot = block.slots.get(field.slot);
    const samePath = sameSlot?.path === field.path ? sameSlot
      : [...block.slots.values()].find((slot) => slot.path === field.path);
    if (samePath) matches.set(block.id, samePath);
  }
  const exact = nearest(order, blockId, matches);
  if (exact !== undefined) return { id: exact, slot: matches.get(exact) };
  const fallback = bound.get(nearest(order, blockId, bound));
  if (fallback) return { id: fallback.id, slot: fallback.slots.get(nearest(slots, field.slot, fallback.slots)) };
}

/** @param {Blocks | undefined} blocks @param {Origin | undefined} origin */
function project(blocks, origin) {
  const selected = new Set(blocks && origin ? [...origin.selected].filter((id) => blocks.has(id)) : []);
  let blockId = null, field = null, range = null;
  if (blocks && origin?.blockId !== undefined) {
    const focus = nearest(origin.order, origin.blockId, selected.size ? selected : blocks);
    const located = locateField(blocks, origin);
    blockId = located?.id ?? focus ?? null;
    if (located) {
      const { slot, path, text } = located.slot;
      if (blockId !== origin.blockId) selected.delete(origin.blockId);
      field = Object.freeze({ slot, path });
      if (path === origin.field?.path) range = clampRange(origin.range, text);
    } else if (!origin.field && blockId === origin.blockId) {
      range = clampRange(origin.range, blocks.get(blockId)?.text);
    }
    if (blockId !== null) selected.add(blockId);
  }
  const ids = Object.freeze(blocks ? [...blocks.keys()].filter((id) => selected.has(id)) : []);
  return { blockId, selected: ids, field, range, cleared: ids.length === 0 };
}

/** @param {Map<Surface, Blocks>} index @param {number} revision @param {Surface | null} source
 * @param {Origin} [origin]
 */
function snapshot(index, revision, source, origin) {
  const activeSurface = index.has(source) ? source : index.keys().next().value ?? null;
  const panes = Object.freeze(TIER1_SURFACE_IDS.map((surface) => {
    const blocks = index.get(surface);
    return Object.freeze({ surface, revision, available: blocks !== undefined, ...project(blocks, origin) });
  }));
  return Object.freeze({ revision, activeSurface, panes });
}

/**
 * Synchronize a document's ordered projections. Supply each block or slot's displayed text, in UTF-16 units.
 * List blocks and declare slot keys in reading order. A range follows its block or Document Field path.
 * A fresh user event captures read().revision + 1. Programmatic callbacks echo the applied pane's revision.
 * Only the next revision can change selection. Refreshing projections advances it and preserves the origin.
 * @param {Projections} [projections]
 */
export function createSelectionSync(projections = {}) {
  let index = indexProjections(projections);
  /** @type {Origin | undefined} */ let origin;
  /** @type {Surface | null} */ let source = null;
  let state = snapshot(index, 0, source);
  return Object.freeze({
    read: () => state,
    /** @param {SelectionEvent} input */
    update(input) {
      const event = record(input, 'Selection event');
      const revision = own(event, 'revision');
      if (!Number.isSafeInteger(revision) || revision !== state.revision + 1) return state;
      const surface = normalizeSurfaceId(own(event, 'surface'));
      const blocks = index.get(surface);
      if (!blocks) return state;
      origin = capture(blocks, event);
      source = surface;
      return state = snapshot(index, revision, source, origin);
    },
    /** @param {Projections} next */
    setProjections(next) {
      index = indexProjections(next);
      return state = snapshot(index, state.revision + 1, source, origin);
    },
  });
}
