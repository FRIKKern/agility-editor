import { fieldPath } from '../model/binding.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';

/** @typedef {import('../model/surface-id.js').Tier1SurfaceId} Surface */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} SurfaceInput */
/** @typedef {Readonly<{
 *   id: string, binding?: { field: string }, boundFieldRefs?: readonly string[],
 *   intent?: { boundFieldRefs?: readonly string[] }, top?: number
 * }>} PreviewBlock */
/** @typedef {Readonly<{ blocks?: readonly PreviewBlock[] | null, maxScrollTop?: number }>} Projection */
/** @typedef {Readonly<Partial<Record<SurfaceInput, Projection | null>>>} Projections */
/** @typedef {Readonly<{
 *   surface?: SurfaceInput | null, blockId?: string | null, bindingPath?: string | null, anchorBlockId?: string | null
 * }>} CursorInput */
/** @typedef {Readonly<{
 *   surface: Surface | null, blockId: string | null, bindingPath: string | null,
 *   highlightedFields: readonly string[], anchorBlockId: string | null
 * }>} Cursor */
/** @typedef {Readonly<{ blockId: string, scrollTop: number | null }>} Anchor */
/** @typedef {Readonly<{
 *   surface: Surface, available: boolean, active: boolean, blockId: string | null,
 *   highlightedBlockIds: readonly string[], scrollAnchor: Anchor | null
 * }>} Pane */
/** @typedef {{ fields: Set<string>, top: number | null }} Block */
/** @typedef {{ blocks: Map<string, Block>, maxScrollTop: number | null }} IndexedProjection */
/** @typedef {Map<Surface, IndexedProjection>} ProjectionIndex */

/** Read only own data slots, including array entries. Extra renderer metadata is ignored.
 * @param {unknown} value @param {string | number} key @returns {unknown}
 */
function own(value, key) {
  if (value == null || typeof value !== 'object') return;
  const slot = Object.getOwnPropertyDescriptor(value, key);
  if (slot && !Object.hasOwn(slot, 'value')) throw new TypeError(`Preview sync requires a data property for ${key}`);
  return slot?.value;
}

/** @param {unknown} value @param {string} key @returns {string | null} */
function blockId(value, key) {
  if (value == null) return null;
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${key} must be a nonempty block ID`);
  return value;
}

/** @param {unknown} value @param {string} key @returns {number | null} */
function coordinate(value, key) {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    throw new RangeError(`${key} must be finite and nonnegative`);
  return value === 0 ? 0 : value;
}

/** @param {unknown} value @param {string} key @returns {unknown[]} */
function list(value, key) {
  if (value == null) return [];
  if (!Array.isArray(value)) throw new TypeError(`${key} must be an array`);
  const length = /** @type {number} */ (own(value, 'length'));
  const items = [];
  for (let index = 0; index < length; index++) {
    const item = own(value, index);
    if (item === undefined) throw new TypeError(`${key} must contain data at index ${index}`);
    items.push(item);
  }
  return items;
}

/** @param {unknown} path */
function qualifyField(path) {
  const name = typeof path === 'string' && path.startsWith('doc.') ? path.slice(4) : path;
  const parts = fieldPath(name);
  if (!parts) throw new TypeError('Preview sync requires a safe Document Field path');
  return `doc.${parts.join('.')}`;
}

/** @param {unknown} block @returns {Set<string>} */
function blockFields(block) {
  const field = own(own(block, 'binding'), 'field');
  const declared = list(own(own(block, 'intent'), 'boundFieldRefs'), 'intent.boundFieldRefs');
  const refs = list(own(block, 'boundFieldRefs'), 'boundFieldRefs');
  if (field !== undefined) refs.push(field);
  return new Set([...declared, ...refs].map(qualifyField));
}

/** @param {Projections | null} projections @returns {ProjectionIndex} */
function indexProjections(projections) {
  /** @type {ProjectionIndex} */ const index = new Map();
  const mail = own(projections, 'mail');
  for (const surface of TIER1_SURFACE_IDS) {
    const canonical = own(projections, surface);
    const projection = surface === 'email' && canonical === undefined ? mail : canonical;
    const source = own(projection, 'blocks');
    const maxScrollTop = coordinate(own(projection, 'maxScrollTop'), 'maxScrollTop');
    if (source == null) continue;
    /** @type {Map<string, Block>} */ const blocks = new Map();
    for (const block of list(source, 'blocks')) {
      const id = blockId(own(block, 'id'), 'id');
      if (id === null || blocks.has(id)) throw new TypeError('A preview needs a unique ID for each block');
      blocks.set(id, { fields: blockFields(block), top: coordinate(own(block, 'top'), 'top') });
    }
    index.set(surface, { blocks, maxScrollTop });
  }
  return index;
}

/** Search the origin first, followed by Tier-1 order, for an ID's projection.
 * @param {ProjectionIndex} index @param {Surface | null} surface @param {string | null} id
 */
function containing(index, surface, id) {
  if (id === null) return;
  const origin = index.get(surface);
  if (origin?.blocks.has(id)) return origin;
  for (const pane of index.values()) if (pane.blocks.has(id)) return pane;
}

/** @param {ProjectionIndex} index @param {CursorInput | null} input @returns {Cursor} */
function readCursor(index, input) {
  const requested = own(input, 'surface');
  const surface = requested == null
    ? TIER1_SURFACE_IDS.find((id) => index.has(id)) ?? null : normalizeSurfaceId(requested);
  const selected = blockId(own(input, 'blockId'), 'blockId');
  const rawAnchor = own(input, 'anchorBlockId');
  const anchorBlockId = rawAnchor === undefined ? selected : blockId(rawAnchor, 'anchorBlockId');
  const path = own(input, 'bindingPath');
  const bindingPath = path == null ? null : qualifyField(path);
  const fields = containing(index, surface, selected)?.blocks.get(selected)?.fields;
  const highlightedFields = Object.freeze(bindingPath ? [bindingPath] : [...(fields ?? [])].sort());
  return Object.freeze({ surface, blockId: selected, bindingPath, highlightedFields, anchorBlockId });
}

/** Keep the exact anchor when possible. Otherwise use the closest surviving block in the reference order.
 * At equal distances the preceding block wins.
 * @param {Map<string, Block>} blocks @param {string} id @param {readonly string[]} order @returns {string | null}
 */
function alignedId(blocks, id, order) {
  if (blocks.has(id)) return id;
  const at = order.indexOf(id);
  if (at < 0) return null;
  for (let distance = 1; distance <= Math.max(at, order.length - 1 - at); distance++) {
    const before = order[at - distance], after = order[at + distance];
    if (blocks.has(before)) return before;
    if (blocks.has(after)) return after;
  }
  return null;
}

/** @param {ProjectionIndex} index @param {Cursor} cursor @param {Surface | null} activeSurface
 * @returns {readonly Pane[]} */
function project(index, cursor, activeSurface) {
  const reference = containing(index, cursor.surface, cursor.anchorBlockId);
  const order = reference ? [...reference.blocks.keys()] : [];
  const fields = new Set(cursor.highlightedFields);
  return Object.freeze(TIER1_SURFACE_IDS.map((surface) => {
    const pane = index.get(surface);
    const highlightedBlockIds = [];
    if (pane && fields.size) {
      for (const [id, block] of pane.blocks) {
        if ([...block.fields].some((field) => fields.has(field))) highlightedBlockIds.push(id);
      }
    }
    const selected = pane?.blocks.has(cursor.blockId) ? cursor.blockId : null;
    const id = pane && cursor.anchorBlockId !== null ? alignedId(pane.blocks, cursor.anchorBlockId, order) : null;
    const top = id === null ? null : pane.blocks.get(id).top;
    const scrollAnchor = id === null ? null : Object.freeze({
      blockId: id, scrollTop: top === null ? null : Math.min(top, pane.maxScrollTop ?? top),
    });
    return Object.freeze({
      surface, available: pane !== undefined, active: surface === activeSurface, blockId: selected,
      highlightedBlockIds: Object.freeze(highlightedBlockIds), scrollAnchor,
    });
  }));
}

/**
 * Normalize a focus event into a detached cursor that can be projected against later pane snapshots.
 * Use the same Universal Block IDs on every surface and list blocks in each pane's reading order.
 * Field names accept both relative paths and paths prefixed with `doc.`.
 * An explicit bindingPath highlights that field. Otherwise all fields attached to the selected block are highlighted.
 * The anchor defaults to the selection. Supply a separate anchorBlockId for scroll events, or null to suppress it.
 * @param {Projections | null} [projections] @param {CursorInput | null} [input]
 */
export function syncSurfaceCursor(projections, input) {
  return readCursor(indexProjections(projections), input);
}

/** Project selection, field highlights and scroll anchors in Web, Email, TUI order.
 * Coordinates are local to each pane. With no measured top, the host can align by the anchor's block ID.
 * @param {Projections | null} [projections] @param {CursorInput | null} [input] */
export function projectFocusAcrossSurfaces(projections, input) {
  return resolveSurfaceSplitView(projections, input).panes;
}

/** Resolve all three slots in display order. Missing projections get empty, inactive slots.
 * An unavailable origin falls back to the first available pane for active focus.
 * @param {Projections | null} [projections] @param {CursorInput | null} [input] */
export function resolveSurfaceSplitView(projections, input) {
  const index = indexProjections(projections);
  const cursor = readCursor(index, input);
  const activeSurface = index.has(cursor.surface)
    ? cursor.surface : TIER1_SURFACE_IDS.find((surface) => index.has(surface)) ?? null;
  return Object.freeze({ activeSurface, cursor, panes: project(index, cursor, activeSurface) });
}
