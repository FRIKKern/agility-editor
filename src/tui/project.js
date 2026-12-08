// Arrangement geometry and rasterization are independent of the terminal and its palette.
import { boxOf } from '../core/gesture/drop.js';
import { suggestCompact } from '../geometry/derive.js';
import { snapshot } from '../geometry/snapshot.js';
import { isPinned } from '../model/place.js';

/** @typedef {import('../model/types.js').Section} Section */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** @typedef {{ x: number, y: number, dir: string }} Handle */

export const WIDTHS = Object.freeze([360, 768, 1024, 1280, 1440]);

/** Mirrors the canvas's default grid tokens at a 16px root. A host may provide its resolved layout tokens. */
export function gridMetrics(/** @type {Section['layout']['grid']} */ grid) {
  const rows = { 'token:row.s': 32, 'token:row.m': 48, 'token:row.l': 64 };
  const gaps = { 'token:gap.s': 8, 'token:gap.m': 16, 'token:gap.l': 24 };
  return { row: rows[grid.row] ?? 48, gap: gaps[grid.gap] ?? 16 };
}

/** Resolve one frame for both drawing and editing. The phone preset requests compact. */
export function resolveFrame(/** @type {Section} */ section, /** @type {number} */ width) {
  const { frames } = section.layout;
  const requested = width < WIDTHS[1] ? 'compact' : 'wide';
  const ref = Object.keys(frames).find((name) => frames[name].ref);
  const name = Object.hasOwn(frames, requested) ? requested : ref;
  const frame = frames[name];
  const pinned = isPinned(frame);
  const places = pinned ? frame.places : suggestCompact(section, frames[ref], frame.cols);
  return { name, frame, pinned, places };
}

/** @param {Block} [block] */
export function bindingField(block) {
  const field = /** @type {{ field?: unknown }} */ (block?.binding)?.field;
  return typeof field === 'string' && field.trim() ? field : null;
}

/** @param {string | null} field */
export const fieldLabel = (field) => field?.startsWith('doc.') ? field : `doc.${field}`;

/**
 * Round independent edges once on a plane with one column and two vertical samples per cell.
 * @param {Box} box @param {number} scale
 */
export function projectBox(box, scale) {
  const left = Math.round(box.x * scale), top = Math.round(box.y * scale);
  return {
    left, top,
    right: Math.max(left + 1, Math.round((box.x + box.width) * scale)),
    bottom: Math.max(top + 1, Math.round((box.y + box.height) * scale)),
  };
}

/** Visible handle positions are also the mouse targets. Corners win when a small box collapses two handles. */
function handlesFor(/** @type {ReturnType<typeof projectBox>} */ box, /** @type {boolean} */ onlyRows) {
  const { left, top, right, bottom } = box;
  const n = Math.floor(top / 2), s = Math.floor((bottom - 1) / 2);
  const e = right - 1, w = left, x = Math.floor((w + e) / 2), y = Math.floor((n + s) / 2);
  /** @type {Handle[]} */
  const points = [{ x: e, y: s, dir: 'se' }, { x: w, y: n, dir: 'nw' },
    { x: e, y: n, dir: 'ne' }, { x: w, y: s, dir: 'sw' }];
  if (onlyRows) return n === s ? [{ x, y: s, dir: 's' }] : [{ x, y: n, dir: 'n' }, { x, y: s, dir: 's' }];
  points.push({ x, y: n, dir: 'n' }, { x, y: s, dir: 's' }, { x: w, y, dir: 'w' }, { x: e, y, dir: 'e' });
  return points.filter((p, i) => points.findIndex((q) => q.x === p.x && q.y === p.y) === i);
}

/**
 * Keep one zoom across presets. The track metrics and pointer conversion share the engine's pixel units.
 * @param {ReturnType<typeof resolveFrame>} resolved
 * @param {Block[]} blocks @param {number} width @param {number} columns
 * @param {{ row: number, gap: number }} metrics @param {string | null} selected
 * @param {{ id: string, area: Place['area'] }} [preview]
 */
export function projectFrame(resolved, blocks, width, columns, { row, gap }, selected, preview) {
  const { frame, places } = resolved;
  const scale = Math.max(1, columns) / WIDTHS[WIDTHS.length - 1];
  // Match grid minmax(0, 1fr), including a grid whose gaps alone exceed its width.
  const track = Math.max(0, (width - gap * (frame.cols - 1)) / frame.cols);
  const measure = snapshot({ left: 0, cols: Array(frame.cols).fill(track), rows: [row], columnGap: gap, rowGap: gap });
  let nextRow = Object.entries(places).reduce((last, [id, p]) => {
    return Math.max(last, (preview?.id === id ? preview.area : p.area)[2]);
  }, 1);
  const boxes = blocks.map((block) => {
    const place = Object.hasOwn(places, block.id) ? places[block.id] : undefined;
    /** @type {Place['area']} */
    const area = preview?.id === block.id ? preview.area
      : place?.area ?? [nextRow, 1, ++nextRow, frame.cols + 1];
    const bounds = projectBox(boxOf(measure, area), scale);
    const active = block.id === selected;
    const handles = active && place ? handlesFor(bounds, frame.cols === 1) : [];
    return { block, area, bounds, handles, active, placed: Boolean(place), z: place?.z ?? 0,
      field: bindingField(block) };
  });
  const contentColumns = boxes.reduce((right, b) => Math.max(right, b.bounds.right), 1);
  const sheetColumns = Math.max(contentColumns, Math.round(width * scale));
  const rows = boxes.reduce((bottom, b) => Math.max(bottom, Math.ceil(b.bounds.bottom / 2)), 0);
  return { measure, scale, boxes, sheetColumns, rows };
}

export const PART = Object.freeze({ sheet: 0, fill: 1, edge: 2, selection: 3, selectedFill: 4 });

/**
 * Compose the visible half-cells in paint order while retaining ownership for labels and hit testing.
 * @param {ReturnType<typeof projectFrame>} projection @param {number} height @param {number} [scroll]
 */
export function rasterize(projection, height, scroll = 0) {
  const { boxes, sheetColumns: width } = projection;
  const roles = new Uint8Array(width * height * 2);
  const owners = new Uint32Array(roles.length);
  const order = boxes.map((box, index) => ({ box, index })).sort((a, b) => a.box.z - b.box.z || a.index - b.index);
  const topHalf = scroll * 2;
  for (const { box, index } of order) {
    const { left, right, top, bottom } = box.bounds;
    for (let y = Math.max(top, topHalf); y < Math.min(bottom, topHalf + 2 * height); y++) {
      for (let x = left; x < right; x++) {
        const i = (y - topHalf) * width + x;
        const edge = x === left || x === right - 1 || y === top || y === bottom - 1;
        roles[i] = edge ? (box.active ? PART.selection : PART.edge) : (box.active ? PART.selectedFill : PART.fill);
        owners[i] = index + 1;
      }
    }
  }
  return { width, height, scroll, roles, owners, order };
}

/** @param {ReturnType<typeof rasterize>} raster @param {number} x @param {number} y */
export function halfCell({ width, roles }, x, y) {
  const i = y * 2 * width + x, upper = roles[i], lower = roles[i + width];
  if (upper === lower) return { glyph: ' ', ink: upper, ground: lower };
  if (upper === PART.sheet) return { glyph: '▄', ink: lower, ground: upper };
  return { glyph: '▀', ink: upper, ground: lower };
}

/**
 * Prefer the selected resize handle, then the frontmost painted box in either half of the cell.
 * @param {ReturnType<typeof rasterize>} raster @param {number} x @param {number} y
 */
export function hitTest({ width, height, scroll, owners, order }, x, y) {
  if (x < 0 || x >= width || y < 0 || y >= height) return null;
  const handleBox = order.find(({ box }) => box.active)?.box;
  const handle = handleBox?.handles.find((p) => p.x === x && p.y === y + scroll);
  if (handle) return { box: handleBox, dir: handle.dir };
  const i = y * 2 * width + x;
  const upper = owners[i], lower = owners[i + width];
  const found = order.findLast(({ index }) => index + 1 === upper || index + 1 === lower);
  return found ? { box: found.box, dir: null } : null;
}
