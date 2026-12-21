// Preview sync: one focus event projected onto the Web, Email and TUI panes. Each caller object is read once per call
// as own data (preview-sync-read.js), and every built-in is taken at load, so page code that later replaces a String,
// Array, Map, Math or Object member decides nothing here. Loops are indexed; nothing is spread or iterated.
import { fieldPath } from '../model/binding.js';
import { normalizeSurfaceId, TIER1_SURFACE_IDS } from '../model/surface-id.js';
import { add, get, has, items, keys, own, put, reader, set } from './preview-sync-read.js';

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
/** @typedef {import('./preview-sync-read.js').Reader} Reader */
/** @typedef {import('./preview-sync-read.js').Keys} Keys */
/** @typedef {{ fields: Keys, top: number | null }} Block */
/** @typedef {{ ids: string[], blocks: Map<string, Block>, maxScrollTop: number | null }} IndexedProjection */
/** @typedef {Map<Surface, IndexedProjection>} ProjectionIndex */

const apply = Reflect.apply, freeze = Object.freeze, isFinite = Number.isFinite, min = Math.min, max = Math.max;
const startsWith = String.prototype.startsWith, slice = String.prototype.slice, trim = String.prototype.trim;
const sort = Array.prototype.sort, SavedMap = Map, SavedTypeError = TypeError, SavedRangeError = RangeError;
/** Our own copy of the Tier-1 order. @type {Surface[]} */ const SURFACES = [];
for (let i = 0; i < TIER1_SURFACE_IDS.length; i++) put(SURFACES, i, TIER1_SURFACE_IDS[i]);

/** @param {unknown} value @param {string} key @returns {string | null} */
function blockId(value, key) {
  if (value == null) return null;
  if (typeof value !== 'string' || !apply(trim, value, [])) {
    throw new SavedTypeError(`${key} must be a nonempty block ID`);
  }
  return value;
}

/** @param {unknown} value @param {string} key @returns {number | null} */
function coordinate(value, key) {
  if (value == null) return null;
  if (typeof value !== 'number' || !isFinite(value) || value < 0)
    throw new SavedRangeError(`${key} must be finite and nonnegative`);
  return value === 0 ? 0 : value;
}

/** @param {unknown} path */
function qualifyField(path) {
  const name = typeof path === 'string' && apply(startsWith, path, ['doc.']) ? apply(slice, path, [4]) : path;
  const parts = fieldPath(name);
  if (!parts) throw new SavedTypeError('Preview sync requires a safe Document Field path');
  let out = 'doc';
  for (let i = 0; i < parts.length; i++) out += `.${parts[i]}`;
  return out;
}

/** @param {Reader} r @param {unknown} block @returns {Keys} */
function blockFields(r, block) {
  const field = own(r, own(r, block, 'binding'), 'field');
  const declared = items(r, own(r, own(r, block, 'intent'), 'boundFieldRefs'), 'intent.boundFieldRefs');
  const refs = items(r, own(r, block, 'boundFieldRefs'), 'boundFieldRefs');
  if (field !== undefined) put(refs, refs.length, field);
  const fields = keys();
  for (let i = 0; i < declared.length; i++) add(fields, qualifyField(declared[i]));
  for (let i = 0; i < refs.length; i++) add(fields, qualifyField(refs[i]));
  return fields;
}

/** @param {Reader} r @param {Projections | null | undefined} projections @returns {ProjectionIndex} */
function indexProjections(r, projections) {
  /** @type {ProjectionIndex} */ const index = new SavedMap();
  const mail = own(r, projections, 'mail');
  for (let s = 0; s < SURFACES.length; s++) {
    const surface = SURFACES[s], canonical = own(r, projections, surface);
    const projection = surface === 'email' && canonical === undefined ? mail : canonical;
    const source = own(r, projection, 'blocks');
    const maxScrollTop = coordinate(own(r, projection, 'maxScrollTop'), 'maxScrollTop');
    if (source == null) continue;
    /** @type {IndexedProjection} */ const pane = { ids: [], blocks: new SavedMap(), maxScrollTop };
    const list = items(r, source, 'blocks');
    for (let i = 0; i < list.length; i++) {
      const block = list[i], id = blockId(own(r, block, 'id'), 'id');
      if (id === null || has(pane.blocks, id)) throw new SavedTypeError('A preview needs a unique ID for each block');
      set(pane.blocks, id, { fields: blockFields(r, block), top: coordinate(own(r, block, 'top'), 'top') });
      put(pane.ids, pane.ids.length, id);
    }
    set(index, surface, pane);
  }
  return index;
}

/** The first Tier-1 surface with a projection. @param {ProjectionIndex} index @returns {Surface | null} */
function firstSurface(index) {
  for (let s = 0; s < SURFACES.length; s++) if (has(index, SURFACES[s])) return SURFACES[s];
  return null;
}

/** Search the origin first, followed by Tier-1 order, for an ID's projection.
 * @param {ProjectionIndex} index @param {Surface | null} surface @param {string | null} id
 */
function containing(index, surface, id) {
  if (id === null) return;
  const origin = surface === null ? undefined : get(index, surface);
  if (origin && has(origin.blocks, id)) return origin;
  for (let s = 0; s < SURFACES.length; s++) {
    const pane = get(index, SURFACES[s]);
    if (pane && has(pane.blocks, id)) return pane;
  }
}

/** @param {Reader} r @param {ProjectionIndex} index @param {CursorInput | null | undefined} input
 * @returns {Cursor} */
function readCursor(r, index, input) {
  const requested = own(r, input, 'surface');
  const surface = requested == null ? firstSurface(index) : normalizeSurfaceId(requested);
  const selected = blockId(own(r, input, 'blockId'), 'blockId');
  const rawAnchor = own(r, input, 'anchorBlockId');
  const anchorBlockId = rawAnchor === undefined ? selected : blockId(rawAnchor, 'anchorBlockId');
  const path = own(r, input, 'bindingPath');
  const bindingPath = path == null ? null : qualifyField(path);
  const pane = containing(index, surface, selected);
  const fields = pane && selected !== null ? get(pane.blocks, selected)?.fields : undefined;
  /** @type {string[]} */ const highlighted = [];
  if (bindingPath) put(highlighted, 0, bindingPath);
  else if (fields) {
    for (let i = 0; i < fields.list.length; i++) put(highlighted, i, fields.list[i]);
    apply(sort, highlighted, []);
  }
  const highlightedFields = freeze(highlighted);
  return freeze({ surface, blockId: selected, bindingPath, highlightedFields, anchorBlockId });
}

/** Keep the exact anchor when possible. Otherwise use the closest surviving block in the reference order.
 * At equal distances the preceding block wins.
 * @param {Map<string, Block>} blocks @param {string} id @param {readonly string[]} order @returns {string | null}
 */
function alignedId(blocks, id, order) {
  if (has(blocks, id)) return id;
  let at = -1;
  for (let i = 0; at < 0 && i < order.length; i++) if (order[i] === id) at = i;
  if (at < 0) return null;
  for (let distance = 1; distance <= max(at, order.length - 1 - at); distance++) {
    const before = at - distance, after = at + distance;
    if (before >= 0 && has(blocks, order[before])) return order[before];
    if (after < order.length && has(blocks, order[after])) return order[after];
  }
  return null;
}

/** Whether the block carries any of `fields`. @param {Block} block @param {Keys} fields */
function highlights(block, fields) {
  for (let i = 0; i < block.fields.list.length; i++) if (has(fields.seen, block.fields.list[i])) return true;
  return false;
}

/** @param {ProjectionIndex} index @param {Cursor} cursor @param {Surface | null} activeSurface
 * @returns {readonly Pane[]} */
function project(index, cursor, activeSurface) {
  const reference = containing(index, cursor.surface, cursor.anchorBlockId);
  const order = reference ? reference.ids : [];
  const fields = keys();
  for (let i = 0; i < cursor.highlightedFields.length; i++) add(fields, cursor.highlightedFields[i]);
  /** @type {Pane[]} */ const panes = [];
  for (let s = 0; s < SURFACES.length; s++) {
    const surface = SURFACES[s], pane = get(index, surface);
    /** @type {string[]} */ const highlightedBlockIds = [];
    for (let i = 0; pane && fields.list.length && i < pane.ids.length; i++) {
      const id = pane.ids[i], block = /** @type {Block} */ (get(pane.blocks, id));
      if (highlights(block, fields)) put(highlightedBlockIds, highlightedBlockIds.length, id);
    }
    const selected = pane && has(pane.blocks, cursor.blockId) ? cursor.blockId : null;
    const id = pane && cursor.anchorBlockId !== null ? alignedId(pane.blocks, cursor.anchorBlockId, order) : null;
    const top = id === null || !pane ? null : /** @type {Block} */ (get(pane.blocks, id)).top;
    const scrollAnchor = id === null || !pane ? null : freeze({
      blockId: id, scrollTop: top === null ? null : min(top, pane.maxScrollTop ?? top),
    });
    put(panes, s, freeze({
      surface, available: pane !== undefined, active: surface === activeSurface, blockId: selected,
      highlightedBlockIds: freeze(highlightedBlockIds), scrollAnchor,
    }));
  }
  return freeze(panes);
}

/**
 * Normalize a focus event into a detached cursor that can be projected against later pane snapshots.
 * Use the same Universal Block IDs on every surface and list blocks in each pane's reading order.
 * Field names accept both relative paths and paths prefixed with `doc.`.
 * An explicit bindingPath highlights that field. Otherwise all fields attached to the selected block are highlighted.
 * The anchor defaults to the selection. Supply a separate anchorBlockId for scroll events, or null to suppress it.
 * Each object is read once as own data; a getter is refused, never run, and a throwing proxy is no data.
 * @param {Projections | null} [projections] @param {CursorInput | null} [input]
 */
export function syncSurfaceCursor(projections, input) {
  const r = reader();
  return readCursor(r, indexProjections(r, projections), input);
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
  const r = reader(), index = indexProjections(r, projections);
  const cursor = readCursor(r, index, input);
  const activeSurface = has(index, cursor.surface) ? cursor.surface : firstSurface(index);
  return freeze({ activeSurface, cursor, panes: project(index, cursor, activeSurface) });
}
