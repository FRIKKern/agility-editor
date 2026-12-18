import { computeSurfaceGrid } from './surface-grid.js';

// Content, options, nodes, areas and viewports are read as own data: no getter or Array.prototype member runs, a
// prototype never supplies a field, a node or a row line, a list length is read once and must be one, and a hostile
// proxy is bad input whose own error never escapes. Bad input is refused with the same RangeError or TypeError.

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Readonly<Area> }} TuiBlock */
/** @typedef {{ cols: number, rows: number, nodes: readonly Readonly<TuiBlock>[] }} TuiContent */
/** @typedef {{ rows: number, headerRows?: number, footerRows?: number, scrollTop?: number }} ViewportOptions */
/** @typedef {{ id: string, startRow: number, endRow: number, clipTopRows: number,
 *   clipBottomRows: number, completelyVisible: boolean }} VisibleBlock */
/** @typedef {Readonly<ReturnType<typeof computeTuiViewport>>} TuiViewport */

const STATUS_ROWS = 1;

// Taken once at load, so a page that replaces one later cannot change what a viewport reads.
const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const create = Object.create;
const isArray = Array.isArray;
const isSafeInteger = Number.isSafeInteger;
const apply = Reflect.apply;
const mathMax = Math.max;
const mathMin = Math.min;
const floor = Math.floor;
const big = BigInt;
const toNumber = Number;
const trim = String.prototype.trim;
const setHas = Set.prototype.has;
const setAdd = Set.prototype.add;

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

/** The own data value at `key`, or undefined: a getter, a prototype or a trap that throws supplies none.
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

/** The own value at `key`, or `fallback` when there is none, as a destructuring default would give.
 * @param {unknown} value @param {string} key @param {number} fallback */
function ownOr(value, key, fallback) {
  const found = own(value, key);
  return found === undefined ? fallback : found;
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

/** @param {unknown} id */
function blank(id) {
  return typeof id !== 'string' || apply(trim, id, []) === '';
}

/** @param {unknown} area @param {number} contentRows */
function blockRows(area, contentRows) {
  const start = own(area, 0);
  const end = own(area, 2);
  if (!isSafeInteger(start) || !isSafeInteger(end) || start < 1 || end <= start || end - 1 > contentRows) {
    throw new RangeError('block row lines must span whole rows within the content');
  }
  return { start: start - 1, end: end - 1 };
}

/** @param {number} scrollTop @param {number} maxScroll */
function clampScroll(scrollTop, maxScroll) {
  return mathMax(0, mathMin(scrollTop, maxScroll));
}

/**
 * The body is the track. Round thumb size down and offset to the nearest row, with ties toward the bottom.
 * @param {number} bodyHeight @param {number} contentRows @param {number} scrollTop @param {number} maxScroll
 */
function scrollbarThumb(bodyHeight, contentRows, scrollTop, maxScroll) {
  if (maxScroll === 0) return { offset: 0, size: 0, visible: false };
  // Integer products keep the proportions exact even for large row counts.
  const size = mathMax(1, toNumber(big(bodyHeight) ** 2n / big(contentRows)));
  const travel = big(bodyHeight - size);
  const range = big(maxScroll);
  const offset = toNumber((big(scrollTop) * travel + range / 2n) / range);
  return { offset, size, visible: true };
}

/**
 * Fit projected TUI content into a terminal, reserving the header, footer and final status row.
 * Chrome must leave at least one body row. Scroll offsets are whole rows above the body.
 * Visible ranges preserve node order and use zero-based, end-exclusive terminal rows.
 * The scrollbar offset is relative to the first body row.
 * @param {Readonly<TuiContent>} content Output of transformWebToTui, or equivalent cell geometry.
 * @param {Readonly<ViewportOptions>} options
 */
export function computeTuiViewport(content, options) {
  // Typed as the counts they must be: each is checked here or by computeSurfaceGrid before it is used.
  const cols = /** @type {number} */ (own(content, 'cols'));
  const contentRows = /** @type {number} */ (own(content, 'rows'));
  const nodes = own(content, 'nodes');
  // One object passed as both is read once, so a proxy cannot answer two row counts.
  const rows = options === content ? contentRows : /** @type {number} */ (own(options, 'rows'));
  const headerRows = /** @type {number} */ (ownOr(options, 'headerRows', 0));
  const footerRows = /** @type {number} */ (ownOr(options, 'footerRows', 0));
  const requestedScroll = /** @type {number} */ (ownOr(options, 'scrollTop', 0));
  if (!isSafeInteger(footerRows) || footerRows < 0) throw new RangeError('invalid footer row count');
  if (!isSafeInteger(contentRows) || contentRows < 0) throw new RangeError('invalid content row count');
  if (!isSafeInteger(requestedScroll)) throw new RangeError('scrollTop must be a whole row offset');
  // Every edge is an own field on an object with no prototype, so a planted Object.prototype.left takes no cells.
  const insets = create(null);
  insets.top = headerRows;
  insets.right = 0;
  insets.bottom = footerRows + STATUS_ROWS;
  insets.left = 0;
  const viewport = create(null);
  viewport.surface = 'tui';
  viewport.width = cols;
  viewport.height = rows;
  viewport.insets = insets;
  const bodyHeight = computeSurfaceGrid(viewport).safeArea.height;
  if (!isSafeInteger(bodyHeight) || bodyHeight < 1) throw new RangeError('insets must leave room in the viewport');
  const maxScroll = mathMax(0, contentRows - bodyHeight);
  const scrollTop = clampScroll(requestedScroll, maxScroll);
  const scrollEnd = scrollTop + bodyHeight;
  const count = lengthOf(nodes);
  if (count < 0) throw new TypeError('terminal blocks must be a list');
  /** @type {VisibleBlock[]} */ const visibleBlocks = [];
  const ids = new Set();
  for (let i = 0; i < count; i += 1) {
    // A hole is no block: Array.prototype never fills it, so a later node never shifts into its place.
    const node = own(nodes, i);
    const id = /** @type {string} */ (own(node, 'id'));
    if (blank(id) || apply(setHas, ids, [id])) throw new TypeError('terminal blocks need unique, nonempty ids');
    apply(setAdd, ids, [id]);
    const rowsOf = blockRows(own(node, 'area'), contentRows);
    const start = rowsOf.start, end = rowsOf.end;
    const visibleStart = mathMax(start, scrollTop);
    const visibleEnd = mathMin(end, scrollEnd);
    if (visibleStart >= visibleEnd) continue;
    const clipTopRows = visibleStart - start;
    const clipBottomRows = end - visibleEnd;
    put(visibleBlocks, visibleBlocks.length, {
      id,
      startRow: headerRows + (visibleStart - scrollTop),
      endRow: headerRows + (visibleEnd - scrollTop),
      clipTopRows,
      clipBottomRows,
      completelyVisible: clipTopRows === 0 && clipBottomRows === 0,
    });
  }
  return {
    cols, rows, headerRows, footerRows, statusRows: STATUS_ROWS, bodyHeight, contentRows, scrollTop, maxScroll,
    visibleBlocks, scrollbar: scrollbarThumb(bodyHeight, contentRows, scrollTop, maxScroll),
  };
}

/** The scroll state of a viewport, each an own whole row count, with at least one body row.
 * @param {unknown} viewport */
function scrollState(viewport) {
  const bodyHeight = /** @type {number} */ (own(viewport, 'bodyHeight'));
  const contentRows = /** @type {number} */ (own(viewport, 'contentRows'));
  const scrollTop = /** @type {number} */ (own(viewport, 'scrollTop'));
  const maxScroll = /** @type {number} */ (own(viewport, 'maxScroll'));
  if (!isSafeInteger(bodyHeight) || bodyHeight < 1 || !isSafeInteger(contentRows) || contentRows < 0
    || !isSafeInteger(scrollTop) || scrollTop < 0 || !isSafeInteger(maxScroll) || maxScroll < 0) {
    throw new RangeError('expected a viewport from computeTuiViewport');
  }
  return { bodyHeight, contentRows, scrollTop, maxScroll };
}

/**
 * Return the signed row delta to add to the viewport's clamped scrollTop.
 * Nearest alignment fully reveals a fitting block or shows the first row of a taller block, as in TUI focus flow.
 * Center alignment places the midpoint at the body midpoint, with half-row ties toward the top.
 * @param {TuiViewport} viewport @param {Readonly<TuiBlock>} block @param {'nearest' | 'center'} [align]
 */
export function scrollIntoView(viewport, block, align = 'nearest') {
  const state = scrollState(viewport);
  const bodyHeight = state.bodyHeight, scrollTop = state.scrollTop;
  const rowsOf = blockRows(own(block, 'area'), state.contentRows);
  const start = rowsOf.start, end = rowsOf.end;
  let offset;
  if (align === 'center') offset = start + floor((end - start - bodyHeight) / 2);
  else if (align === 'nearest') offset = mathMin(start, mathMax(scrollTop, end - bodyHeight));
  else throw new RangeError('expected nearest or center alignment');
  return clampScroll(offset, state.maxScroll) - scrollTop;
}

/** Return the next absolute scroll offset after moving up one body height. @param {TuiViewport} viewport */
export function pageUp(viewport) {
  const state = scrollState(viewport);
  return mathMax(0, state.scrollTop - state.bodyHeight);
}

/** Return the next absolute scroll offset after moving down one body height. @param {TuiViewport} viewport */
export function pageDown(viewport) {
  const state = scrollState(viewport);
  return mathMin(state.maxScroll, state.scrollTop + state.bodyHeight);
}

/** Return the first scroll offset. */
export function home() {
  return 0;
}

/** Return the last scroll offset. @param {TuiViewport} viewport */
export function end(viewport) {
  return scrollState(viewport).maxScroll;
}
