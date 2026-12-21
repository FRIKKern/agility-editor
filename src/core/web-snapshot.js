import { areaToRect, gridSnapshot, selectFrame } from '../geometry/breakpoints.js';
import { compactSuggestion } from '../geometry/compact-policy.js';
import { fieldPath, isRecord } from '../model/binding.js';
import { normalizeIntent } from '../model/intent.js';
import { frameAt, isPinned, validateSection } from '../model/place.js';
import { readArguments } from './web-snapshot-read.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Frame} Frame */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {'wide' | 'sheet' | 'compact'} View */
/** @typedef {{ width?: number, columnGap?: number, rowGap?: number, rowHeight?: number,
 *   columnWidths?: readonly number[], rowHeights?: readonly number[] }} Metrics */

const VIEWPORTS = Object.freeze({ wide: 1280, sheet: 768, compact: 360 });
// The canvas grid token fallbacks at the default root font size and spacing unit.
const ROWS = new Map([['token:row.s', 32], ['token:row.m', 48], ['token:row.l', 64]]);
const GAPS = new Map([['token:gap.s', 8], ['token:gap.m', 16], ['token:gap.l', 24]]);
const HEADING_SCALES = [2, 1.5, 1.17, 1, 0.83, 0.67];
const VIEWS = /** @type {const} */ (['wide', 'sheet', 'compact']);
const isList = Array.isArray, SavedTypeError = TypeError;
// A view with no metrics of its own: no prototype, so a planted Object.prototype.width supplies no size.
const NO_METRICS = Object.freeze(/** @type {Metrics} */ ({ __proto__: null }));

/** Whether a value read as own data is a record: an object and no list. @param {unknown} value
 * @returns {value is Record<string, unknown>} */
const isRecordCopy = (value) => value !== null && typeof value === 'object' && !isList(value);

/** @param {unknown} value @returns {value is string} */
const named = (value) => typeof value === 'string' && Boolean(value.trim());

/** @param {unknown} value */
const dimension = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** @param {Section} section */
function checkSection(section) {
  if (!named(section?.id) || !Array.isArray(section.blocks) ||
    [...section.blocks].some((block) => !named(block?.id) || !named(block?.type))) {
    throw new TypeError('expected a section with an id and a list of named blocks');
  }
  if (new Set(section.blocks.map(({ id }) => id)).size !== section.blocks.length) {
    throw new TypeError('block ids must be unique within a section');
  }
  const [finding] = validateSection(section);
  if (finding) throw new TypeError(`${finding.path}: ${finding.message}`);
  for (const { cols, places } of Object.values(section.layout.frames)) {
    if (!Number.isSafeInteger(cols + 1) || Object.values(places ?? {}).some(({ area, focal }) =>
      ![...area].every(Number.isSafeInteger) || (focal && ![...focal].every(dimension)))) {
      throw new RangeError('expected safe grid lines and a complete focal point');
    }
  }
}

/** @param {Block} block */
function blockDetails(block) {
  const { priority = 0, boundFieldRefs = [] } = normalizeIntent(block.intent);
  const field = isRecord(block.binding) ? block.binding.field : undefined;
  const legacy = Array.isArray(block.boundFieldRefs) ? block.boundFieldRefs : [];
  /** @type {string[]} */
  const refs = [...new Set([...boundFieldRefs, ...legacy, field].filter((ref) => fieldPath(ref)))].sort();
  const raw = typeof block.level === 'number' && !Number.isNaN(block.level) ? block.level : 2;
  const level = Math.min(6, Math.max(1, Math.round(raw)));
  const heading = block.type === 'heading' || typeof block.heading === 'string';
  return { id: block.id, type: block.type, priority, typographyScale: heading ? HEADING_SCALES[level - 1] : 1,
    boundFieldRefs: refs };
}

/** @param {Block[]} blocks @param {Frame} frame @param {Frame} ref @returns {Map<string, Place>} */
function framePlaces(blocks, frame, ref) {
  if (isPinned(frame)) return new Map(Object.entries(frame.places));
  // The M0 suggestion the canvas draws and an edit pins (compact-policy.js), safe for ids such as __proto__.
  const suggestion = compactSuggestion(/** @type {Section} */ ({ blocks }), ref, frame.cols);
  return new Map(blocks.map(({ id }) => [id, suggestion[id]]));
}

/** @param {readonly number[] | undefined} sizes @param {number} count @param {number} gap @param {string} axis */
function resolvedTracks(sizes, count, gap, axis) {
  if (sizes === undefined) return;
  if (!Array.isArray(sizes) || sizes.length !== count || ![...sizes].every(dimension)) {
    throw new RangeError(`expected ${count} resolved ${axis} tracks`);
  }
  let start = 0;
  return sizes.map((size) => {
    const edge = { start, end: start + size };
    if (!dimension(edge.end)) throw new RangeError(`resolved ${axis} tracks exceed the coordinate range`);
    start = edge.end + gap;
    return edge;
  });
}

/** @param {Section} section @param {View} view @param {ReturnType<typeof blockDetails>[]} details
 * @param {string} reference @param {Set<string>} leads @param {Metrics} [metrics] */
function describeFrame(section, view, details, reference, leads, metrics = NO_METRICS) {
  const viewportWidth = VIEWPORTS[view];
  const { frames, grid: tokens } = section.layout;
  const preferred = selectFrame(viewportWidth);
  // A wide-only section's compact frame is the derived one it implies (model/place.js), not the wide boxes.
  const sourceFrame = frameAt(section, preferred) ? preferred : reference;
  const frame = /** @type {Frame} */ (frameAt(section, sourceFrame));
  const { cols } = frame;
  const gap = GAPS.get(tokens.gap) ?? 16;
  const { width = viewportWidth, rowHeight = ROWS.get(tokens.row) ?? 48,
    columnGap = gap, rowGap = gap, columnWidths, rowHeights } = metrics;
  if (![width, rowHeight, columnGap, rowGap].every(dimension) || width === 0 || rowHeight === 0) {
    throw new RangeError('expected positive grid width and row height and nonnegative gaps');
  }

  const places = framePlaces(section.blocks, frame, frames[reference]);
  let nextRow = 1;
  for (const { area } of places.values()) nextRow = Math.max(nextRow, area[2]);
  const entries = details.map(({ id }) => {
    if (places.has(id)) return places.get(id);
    /** @type {Place} */ const place = { area: [nextRow, 1, nextRow + 1, cols + 1] };
    nextRow += 1;
    return place;
  });
  if (!Number.isSafeInteger(nextRow)) throw new RangeError('block rows exceed the grid line range');
  const columns = resolvedTracks(columnWidths, cols, columnGap, 'column');
  const rows = resolvedTracks(rowHeights, nextRow - 1, rowGap, 'row');
  const grid = gridSnapshot({ width, cols, rowHeight, columnGap, rowGap });
  const right = columns?.at(-1)?.end ?? grid.colEnd.at(-1);
  const height = rows?.at(-1)?.end ?? (nextRow === 1 ? 0 : (nextRow - 1) * grid.pitch - rowGap);
  if (![right, height].every(dimension)) throw new RangeError('frame exceeds the coordinate range');

  const weighted = details.map(({ priority, boundFieldRefs, ...block }, readingOrderIndex) => {
    const { area, focal, z = 0 } = entries[readingOrderIndex];
    const [r0, c0, r1, c1] = area;
    const box = areaToRect(grid, area);
    if (columns) {
      box.x = columns[c0 - 1].start;
      box.width = columns[c1 - 2].end - box.x;
    }
    if (rows) {
      box.y = rows[r0 - 1].start;
      box.height = rows[r1 - 2].end - box.y;
    }
    if (!Object.values(box).every(dimension)) throw new RangeError('block box exceeds the coordinate range');
    const weight = right && height ? (box.width / right) * (box.height / height) : 0;
    return { ...block, boundFieldRefs: [...boundFieldRefs],
      area: /** @type {Place['area']} */ ([...area]), box, readingOrderIndex, z,
      focal: focal ? /** @type {[number, number]} */ ([...focal]) : null,
      weight: weight * (1 + priority) * (leads.has(block.id) ? 2 : 1) };
  });
  const total = weighted.reduce((sum, { weight }) => sum + weight, 0);
  const blocks = weighted.map(({ weight, ...block }) => ({ ...block, focalWeight: total ? weight / total : 0 }));
  return { viewportWidth, sourceFrame, pinned: isPinned(frame), cols, width, height, blocks };
}

/**
 * Build the Web reference for surface inspection from a section, in authored reading order.
 * Sheet uses the responsive Web layout at 768 px. Boxes are in CSS pixels from the grid content-box origin.
 * Supply resolved content width, gaps and track sizes when inspecting a rendered grid with auto-grown rows.
 * Typography is relative to the body size. Focal weight is each block's share of the total box area weighted
 * by (1 + author priority) and doubled for section leads. Overlapping placements retain their authored z-order.
 * @param {Section} section @param {Partial<Record<View, Metrics>>} [metrics]
 */
export function buildWebSnapshot(section, metrics = {}) {
  // Each object of the caller's is read once, as own data; the snapshot is built from those copies alone.
  const own = readArguments(section, metrics);
  if (!isRecordCopy(own.section) || !isList(own.section.blocks) || !own.section.blocks.every(isRecordCopy)) {
    throw new SavedTypeError('expected a section with an id and a list of named blocks');
  }
  const sizes = own.metrics === undefined ? NO_METRICS : own.metrics;
  if (!isRecordCopy(sizes) || !VIEWS.every((view) => sizes[view] === undefined || isRecordCopy(sizes[view]))) {
    throw new SavedTypeError('expected metrics as a record of views, each a record of sizes');
  }
  return snapshot(/** @type {Section} */ (/** @type {unknown} */ (own.section)),
    /** @type {Partial<Record<View, Metrics>>} */ (sizes));
}

/** @param {Section} section @param {Partial<Record<View, Metrics>>} metrics */
function snapshot(section, metrics) {
  checkSection(section);
  const reference = Object.keys(section.layout.frames).find((name) => section.layout.frames[name].ref === true);
  const leads = new Set(section.layout.relations.filter(({ rel }) => rel === 'lead').map(({ block }) => block));
  const details = section.blocks.map(blockDetails);
  return { surface: /** @type {const} */ ('web'), sectionId: section.id, frames: {
    wide: describeFrame(section, 'wide', details, reference, leads, metrics.wide),
    sheet: describeFrame(section, 'sheet', details, reference, leads, metrics.sheet),
    compact: describeFrame(section, 'compact', details, reference, leads, metrics.compact),
  } };
}
