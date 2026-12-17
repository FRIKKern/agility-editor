import { detectTextClipping, measureTextBlock } from './text-fit.js';

// Viewports, insets, item lists and items are read as own data: no getter or prototype member supplies a field, each
// field and a list's length are read once, and a hostile proxy reads as no data, so the usual RangeError or TypeError
// names what is missing instead of a trap's own error. The built-ins used here are taken once at load.

/** @typedef {{ top?: number, right?: number, bottom?: number, left?: number }} Insets */
/** @typedef {{ width: number, insets?: Readonly<Insets> } & (
 *   { surface: 'web' | 'tui', height: number } | { surface: 'mail', height?: number }
 * )} Viewport */
/** @typedef {{ x: number, y: number, width: number, height: number | null }} Bounds */
/** @typedef {{ id: string, height: number, span?: number, interactive?: boolean, text?: string }} GridItem */
/** @typedef {{ id: string, span: number, x: number, y: number, width: number, height: number }} Box */
/** @typedef {import('../model/types.js').Finding & { delta: number }} FitFinding */

const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const create = Object.create;
const isArray = Array.isArray;
const apply = Reflect.apply;
const isFinite = Number.isFinite;
const isSafeInteger = Number.isSafeInteger;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const min = Math.min;
const max = Math.max;
const trim = String.prototype.trim;

const MAIL_SHEET_WIDTH = 600;
const WEB_TOUCH_SIZE = 44;
const EDGES = ['top', 'right', 'bottom', 'left'];

/** The own, enumerable data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
 * @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = describe(value, key);
    if (entry === undefined || !hasOwn(entry, 'value')) return undefined;
    return !enumerable || entry.enumerable === true ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A list's own length, read once, when it is a safe integer from 0 to 2^32 - 1; else -1. @param {unknown} list */
function lengthOf(list) {
  let isList = false;
  try {
    isList = isArray(list);
  } catch {
    return -1;
  }
  const length = isList ? own(list, 'length', false) : -1;
  return isSafeInteger(length) && length >= 0 && length <= 0xffffffff ? length : -1;
}

/** Puts `value` at `index` as data: no setter on a prototype runs, Object.prototype.get cannot make it an accessor.
 * @template T @param {T[]} list @param {number} index @param {T} value */
function put(list, index, value) {
  const entry = create(null);
  entry.value = value;
  entry.writable = true;
  entry.enumerable = true;
  entry.configurable = true;
  define(list, index, entry);
}

/** @param {number} value @param {string} name @param {boolean} cells @param {boolean} [positive] */
function checkSize(value, name, cells, positive = false) {
  if (!isFinite(value) || value > MAX_SAFE || value < 0 || (positive && value === 0)
    || (cells && !isSafeInteger(value))) {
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
export function computeSurfaceGrid(viewport) {
  const surface = own(viewport, 'surface');
  if (surface !== 'web' && surface !== 'mail' && surface !== 'tui') {
    throw new RangeError('surface must be web, mail or tui');
  }
  const width = own(viewport, 'width'), height = own(viewport, 'height'), insets = own(viewport, 'insets');
  const cells = surface === 'tui';
  const bounded = surface !== 'mail' || height !== undefined;
  checkSize(width, 'viewport width', cells, true);
  if (bounded) checkSize(height, 'viewport height', cells, true);
  if (insets !== undefined && (insets === null || (typeof insets !== 'object' && typeof insets !== 'function'))) {
    throw new TypeError('insets must be an object');
  }

  /** @type {number[]} */ const sizes = [];
  for (let i = 0; i < EDGES.length; i += 1) {
    const value = own(insets, EDGES[i]);
    const size = value === undefined ? 0 : value;
    checkSize(size, `${EDGES[i]} inset`, cells);
    put(sizes, i, size);
  }
  const top = sizes[0], right = sizes[1], bottom = sizes[2], left = sizes[3];
  const safeWidth = width - right - left;
  const safeHeight = bounded ? height - bottom - top : null;
  if (!isFinite(safeWidth) || safeWidth <= 0 || (safeHeight !== null && !(isFinite(safeHeight) && safeHeight > 0))) {
    throw new RangeError('insets must leave room in the viewport');
  }
  if (!bounded && bottom > 0) throw new RangeError('a bottom inset needs a viewport height');

  /** @type {Bounds} */
  const safeArea = { x: left, y: top, width: safeWidth, height: safeHeight };
  const sheetWidth = min(safeWidth, MAIL_SHEET_WIDTH);
  const sheet = surface === 'mail'
    ? { x: left + (safeWidth - sheetWidth) / 2, y: top, width: sheetWidth, height: safeHeight } : null;
  const cols = cells ? safeWidth : surface === 'web' ? webCols(safeWidth) : 1;
  return { surface, unit: cells ? 'cell' : 'px', safeArea, sheet, cols,
    mode: sheet ? 'safe-stack' : 'grid', trackWidth: (sheet ?? safeArea).width / cols,
    foldY: surface === 'web' ? height - bottom : null,
    minTouchSize: surface === 'web' ? WEB_TOUCH_SIZE : null };
}

/** A checked copy of the item's own fields. @param {unknown} item @param {object} ids @param {boolean} cells
 * @returns {{ id: string, height: number, span: number | undefined, interactive: boolean | undefined,
 *   text: string | undefined }} */
function readItem(item, ids, cells) {
  const id = own(item, 'id');
  if (typeof id !== 'string' || apply(trim, id, []) === '' || hasOwn(ids, id)) {
    throw new TypeError('grid items need unique, nonempty ids');
  }
  put(/** @type {any} */ (ids), /** @type {any} */ (id), true);
  const height = own(item, 'height'), span = own(item, 'span');
  const interactive = own(item, 'interactive'), text = own(item, 'text');
  checkSize(height, 'item height', cells, true);
  if (span !== undefined && (!isSafeInteger(span) || span < 1)) {
    throw new RangeError('item span must be a positive whole number of tracks');
  }
  if (interactive !== undefined && typeof interactive !== 'boolean') {
    throw new TypeError('interactive must be a boolean');
  }
  if (text !== undefined && typeof text !== 'string') throw new TypeError('item text must be a string');
  return { id, height, span, interactive, text };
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
  const count = lengthOf(items);
  if (count < 1) throw new TypeError('expected at least one grid item');
  const bounds = grid.sheet ?? grid.safeArea;
  const x = bounds.x, y = bounds.y, width = bounds.width, height = bounds.height;
  const cols = grid.cols, surface = grid.surface, minTouchSize = grid.minTouchSize;
  const cells = surface === 'tui';
  /** @type {Box[]} */ const boxes = [];
  /** @type {FitFinding[]} */ const findings = [];
  const ids = create(null);
  let used = 0, top = 0, rowHeight = 0;

  for (let index = 0; index < count; index += 1) {
    const item = readItem(own(items, index), ids, cells);
    const span = min(item.span ?? cols, cols);
    if (span > cols - used) {
      top += rowHeight;
      used = 0;
      rowHeight = 0;
    }
    const box = { id: item.id, span, x: x + (cells ? used : width * (used / cols)), y: y + top,
      width: cells ? span : width * (span / cols), height: item.height };
    const end = top + item.height;
    checkSize(y + end, 'item bottom', cells);
    put(boxes, index, box);
    used += span;
    rowHeight = max(rowHeight, item.height);

    /** @param {string} code @param {string} message @param {number} delta */
    const add = (code, message, delta) => put(findings, findings.length,
      { code, path: `items[${index}]`, message, delta });
    if (height !== null && end > height) {
      if (surface === 'web') add('below-fold', 'item extends below the safe fold', end - height);
      else add('vertical-overflow', 'item extends past the safe area', end - height);
    }
    if (item.interactive === true && minTouchSize !== null) {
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
        const natural = measureTextBlock(item.text, { surface: 'tui', width: MAX_SAFE });
        const extra = measured.lineCount - natural.lineCount;
        if (extra > 0) add('text-wrap', 'text needs additional cell rows to wrap', extra);
      }
    }
  }
  return { surface: grid.surface, unit: grid.unit, safeArea: grid.safeArea, sheet: grid.sheet, cols: grid.cols,
    mode: grid.mode, trackWidth: grid.trackWidth, foldY: grid.foldY, minTouchSize: grid.minTouchSize,
    boxes, contentHeight: top + rowHeight, findings };
}
