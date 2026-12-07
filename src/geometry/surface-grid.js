import { detectTextClipping, measureTextBlock } from './text-fit.js';

/** @typedef {{ top?: number, right?: number, bottom?: number, left?: number }} Insets */
/** @typedef {{ width: number, insets?: Readonly<Insets> } & (
 *   { surface: 'web' | 'tui', height: number } | { surface: 'mail', height?: number }
 * )} Viewport */
/** @typedef {{ x: number, y: number, width: number, height: number | null }} Bounds */
/** @typedef {{ id: string, height: number, span?: number, interactive?: boolean, text?: string }} GridItem */
/** @typedef {{ id: string, span: number, x: number, y: number, width: number, height: number }} Box */
/** @typedef {import('../model/types.js').Finding & { delta: number }} FitFinding */

const MAIL_SHEET_WIDTH = 600;
const WEB_TOUCH_SIZE = 44;

/** @param {number} value @param {string} name @param {boolean} cells @param {boolean} [positive] */
function checkSize(value, name, cells, positive = false) {
  if (!Number.isFinite(value) || value > Number.MAX_SAFE_INTEGER || value < 0 || (positive && value === 0)
    || (cells && !Number.isSafeInteger(value))) {
    throw new RangeError(`invalid ${name} in ${cells ? 'whole cells' : 'pixels'}`);
  }
}

/** @param {number} width */
function webCols(width) {
  if (width >= 1024) return 24;
  return width >= 768 ? 12 : 8;
}

/**
 * Resolve equal, contiguous column tracks within the viewport's safe area. Web uses 24, 12 or 8 columns at
 * safe widths of 1024+, 768+ or below 768 pixels. Mail uses one column in a centered sheet up to 600 pixels
 * wide and can omit height for continuous flow. A terminal uses one track per usable cell column.
 * Insets reserve space from the viewport edges and must leave positive room on each bounded axis.
 * @param {Readonly<Viewport>} viewport
 */
export function computeSurfaceGrid({ surface, width, height, insets = {} }) {
  if (surface !== 'web' && surface !== 'mail' && surface !== 'tui') {
    throw new RangeError('surface must be web, mail or tui');
  }
  const cells = surface === 'tui';
  const bounded = surface !== 'mail' || height !== undefined;
  checkSize(width, 'viewport width', cells, true);
  if (bounded) checkSize(height, 'viewport height', cells, true);

  const { top = 0, right = 0, bottom = 0, left = 0 } = insets;
  for (const [edge, size] of Object.entries({ top, right, bottom, left })) {
    checkSize(size, `${edge} inset`, cells);
  }
  const safeWidth = width - right - left;
  const safeHeight = bounded ? height - bottom - top : null;
  if (safeWidth <= 0 || (safeHeight !== null && safeHeight <= 0)) {
    throw new RangeError('insets must leave room in the viewport');
  }
  if (!bounded && bottom > 0) throw new RangeError('a bottom inset needs a viewport height');

  /** @type {Bounds} */
  const safeArea = { x: left, y: top, width: safeWidth, height: safeHeight };
  const sheetWidth = Math.min(safeWidth, MAIL_SHEET_WIDTH);
  const sheet = surface === 'mail'
    ? { ...safeArea, x: left + (safeWidth - sheetWidth) / 2, width: sheetWidth } : null;
  const cols = cells ? safeWidth : surface === 'web' ? webCols(safeWidth) : 1;
  return { surface, unit: cells ? 'cell' : 'px', safeArea, sheet, cols,
    mode: sheet ? 'safe-stack' : 'grid', trackWidth: (sheet ?? safeArea).width / cols,
    foldY: surface === 'web' ? height - bottom : null,
    minTouchSize: surface === 'web' ? WEB_TOUCH_SIZE : null };
}

/** @param {GridItem} item @param {Set<string>} ids @param {boolean} cells */
function checkItem(item, ids, cells) {
  if (typeof item?.id !== 'string' || !item.id.trim() || ids.has(item.id)) {
    throw new TypeError('grid items need unique, nonempty ids');
  }
  ids.add(item.id);
  checkSize(item.height, 'item height', cells, true);
  if (item.span !== undefined && (!Number.isSafeInteger(item.span) || item.span < 1)) {
    throw new RangeError('item span must be a positive whole number of tracks');
  }
  if (item.interactive !== undefined && typeof item.interactive !== 'boolean') {
    throw new TypeError('interactive must be a boolean');
  }
  if (item.text !== undefined && typeof item.text !== 'string') throw new TypeError('item text must be a string');
}

/**
 * Fit boxes in input order. Each box requests a span (default full width) and a measured height in surface units.
 * A span clamps to the current grid, and a box starts a new row when it exceeds the remaining tracks.
 * A row advances by its tallest box. Text is measured at the assigned width and findings include the shortfalls.
 * On Web, the fold and touch findings report budgets without moving or resizing the planned boxes.
 * @param {Readonly<Viewport>} viewport @param {readonly Readonly<GridItem>[]} items
 */
export function fitSurfaceGrid(viewport, items) {
  const grid = computeSurfaceGrid(viewport);
  if (!Array.isArray(items) || !items.length) throw new TypeError('expected at least one grid item');
  const { x, y, width, height } = grid.sheet ?? grid.safeArea;
  const { cols, surface, minTouchSize } = grid;
  const cells = surface === 'tui';
  /** @type {Box[]} */ const boxes = [];
  /** @type {FitFinding[]} */ const findings = [];
  const ids = new Set();
  let used = 0, top = 0, rowHeight = 0;

  for (const [index, item] of items.entries()) {
    checkItem(item, ids, cells);
    const span = Math.min(item.span ?? cols, cols);
    if (span > cols - used) {
      top += rowHeight;
      used = 0;
      rowHeight = 0;
    }
    const box = { id: item.id, span, x: x + (cells ? used : width * (used / cols)), y: y + top,
      width: cells ? span : width * (span / cols), height: item.height };
    const end = top + item.height;
    checkSize(y + end, 'item bottom', cells);
    boxes.push(box);
    used += span;
    rowHeight = Math.max(rowHeight, item.height);

    const add = (code, message, delta) => findings.push({ code, path: `items[${index}]`, message, delta });
    if (height !== null && end > height) {
      if (surface === 'web') add('below-fold', 'item extends below the safe fold', end - height);
      else add('vertical-overflow', 'item extends past the safe area', end - height);
    }
    if (item.interactive && minTouchSize !== null) {
      if (box.width < minTouchSize) add('touch-width', 'target is too narrow', minTouchSize - box.width);
      if (box.height < minTouchSize) add('touch-height', 'target is too short', minTouchSize - box.height);
    }
    if (item.text !== undefined) {
      /** @type {import('./text-fit.js').TextFitOptions} */
      const options = { surface: cells ? 'tui' : 'web' };
      const measured = detectTextClipping(item.text, box, options);
      if (measured.horizontalOverflow) {
        add('text-horizontal-overflow', 'an unbreakable token exceeds the box width', measured.horizontalDelta);
      }
      if (measured.verticalClipping) {
        add('text-vertical-overflow', 'text exceeds the box height', measured.verticalDelta);
      }
      if (cells) {
        const natural = measureTextBlock(item.text, { ...options, width: Number.MAX_SAFE_INTEGER });
        const extra = measured.lineCount - natural.lineCount;
        if (extra > 0) add('text-wrap', 'text needs additional cell rows to wrap', extra);
      }
    }
  }
  return { ...grid, boxes, contentHeight: top + rowHeight, findings };
}
