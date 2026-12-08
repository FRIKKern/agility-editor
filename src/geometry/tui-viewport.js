import { computeSurfaceGrid } from './surface-grid.js';

/** @typedef {import('../model/types.js').Area} Area */
/** @typedef {{ id: string, area: Readonly<Area> }} TuiBlock */
/** @typedef {{ cols: number, rows: number, nodes: readonly Readonly<TuiBlock>[] }} TuiContent */
/** @typedef {{ rows: number, headerRows?: number, footerRows?: number, scrollTop?: number }} ViewportOptions */
/** @typedef {{ id: string, startRow: number, endRow: number, clipTopRows: number,
 *   clipBottomRows: number, completelyVisible: boolean }} VisibleBlock */
/** @typedef {Readonly<ReturnType<typeof computeTuiViewport>>} TuiViewport */

const STATUS_ROWS = 1;

/** @param {Readonly<Area>} area @param {number} contentRows */
function blockRows(area, contentRows) {
  const start = area?.[0];
  const end = area?.[2];
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end <= start
    || end - 1 > contentRows) {
    throw new RangeError('block row lines must span whole rows within the content');
  }
  return { start: start - 1, end: end - 1 };
}

/** @param {number} scrollTop @param {number} maxScroll */
function clampScroll(scrollTop, maxScroll) {
  return Math.max(0, Math.min(scrollTop, maxScroll));
}

/**
 * The body is the track. Round thumb size down and offset to the nearest row, with ties toward the bottom.
 * @param {number} bodyHeight @param {number} contentRows @param {number} scrollTop @param {number} maxScroll
 */
function scrollbarThumb(bodyHeight, contentRows, scrollTop, maxScroll) {
  if (maxScroll === 0) return { offset: 0, size: 0, visible: false };
  // Integer products keep the proportions exact even for large row counts.
  const size = Math.max(1, Number(BigInt(bodyHeight) ** 2n / BigInt(contentRows)));
  const travel = BigInt(bodyHeight - size);
  const range = BigInt(maxScroll);
  const offset = Number((BigInt(scrollTop) * travel + range / 2n) / range);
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
export function computeTuiViewport({ cols, rows: contentRows, nodes }, { rows, headerRows = 0, footerRows = 0,
  scrollTop: requestedScroll = 0 }) {
  if (!Number.isSafeInteger(footerRows) || footerRows < 0) throw new RangeError('invalid footer row count');
  if (!Number.isSafeInteger(contentRows) || contentRows < 0) throw new RangeError('invalid content row count');
  if (!Number.isSafeInteger(requestedScroll)) throw new RangeError('scrollTop must be a whole row offset');
  const { safeArea: { height: bodyHeight } } = computeSurfaceGrid({
    surface: 'tui', width: cols, height: rows, insets: { top: headerRows, bottom: footerRows + STATUS_ROWS },
  });
  const maxScroll = Math.max(0, contentRows - bodyHeight);
  const scrollTop = clampScroll(requestedScroll, maxScroll);
  const scrollEnd = scrollTop + bodyHeight;
  /** @type {VisibleBlock[]} */ const visibleBlocks = [];
  const ids = new Set();
  for (const node of nodes) {
    if (typeof node?.id !== 'string' || !node.id.trim() || ids.has(node.id)) {
      throw new TypeError('terminal blocks need unique, nonempty ids');
    }
    ids.add(node.id);
    const { start, end } = blockRows(node.area, contentRows);
    const visibleStart = Math.max(start, scrollTop);
    const visibleEnd = Math.min(end, scrollEnd);
    if (visibleStart >= visibleEnd) continue;
    const clipTopRows = visibleStart - start;
    const clipBottomRows = end - visibleEnd;
    visibleBlocks.push({
      id: node.id,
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

/**
 * Return the signed row delta to add to the viewport's clamped scrollTop.
 * Nearest alignment fully reveals a fitting block or shows the first row of a taller block, as in TUI focus flow.
 * Center alignment places the midpoint at the body midpoint, with half-row ties toward the top.
 * @param {TuiViewport} viewport @param {Readonly<TuiBlock>} block @param {'nearest' | 'center'} [align]
 */
export function scrollIntoView({ bodyHeight, contentRows, scrollTop, maxScroll }, block, align = 'nearest') {
  const { start, end } = blockRows(block.area, contentRows);
  let offset;
  if (align === 'center') offset = start + Math.floor((end - start - bodyHeight) / 2);
  else if (align === 'nearest') offset = Math.min(start, Math.max(scrollTop, end - bodyHeight));
  else throw new RangeError('expected nearest or center alignment');
  return clampScroll(offset, maxScroll) - scrollTop;
}

/** Return the next absolute scroll offset after moving up one body height. @param {TuiViewport} viewport */
export function pageUp({ scrollTop, bodyHeight }) {
  return Math.max(0, scrollTop - bodyHeight);
}

/** Return the next absolute scroll offset after moving down one body height. @param {TuiViewport} viewport */
export function pageDown({ scrollTop, bodyHeight, maxScroll }) {
  return Math.min(maxScroll, scrollTop + bodyHeight);
}

/** Return the first scroll offset. */
export function home() {
  return 0;
}

/** Return the last scroll offset. @param {TuiViewport} viewport */
export function end({ maxScroll }) {
  return maxScroll;
}
