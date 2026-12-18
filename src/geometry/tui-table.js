import { fitCell, prepareCell, put, reader } from './tui-table-cells.js';

// The table, its options, columns and rows are read as own data (tui-table-cells.js reads cells): a getter, an
// inherited field, an Array.prototype member or a hostile proxy never decides a plan. Bad input is refused with the
// same RangeError or TypeError as before, and the plan is built with indexed loops over fresh arrays.

/** @typedef {import('./tui-table-cells.js').Cell} Cell */
/** @typedef {import('./tui-table-cells.js').FittedCell} FittedCell */
/** @typedef {import('./tui-table-cells.js').PreparedCell} PreparedCell */
/** @typedef {import('./tui-table-cells.js').Reader} Reader */
/** @typedef {{ header: Cell, minWidth?: number, maxWidth?: number, weight?: number, priority?: number }} Column */
/** @typedef {{ columns: readonly Readonly<Column>[], rows: readonly (readonly Cell[])[] }} Table */

// Taken once at load, so a page that replaces one later cannot change a plan.
const isSafeInteger = Number.isSafeInteger;
const isFinite = Number.isFinite;
const mathMax = Math.max;
const mathMin = Math.min;
const floor = Math.floor;
const MAX_WIDTH = Number.MAX_SAFE_INTEGER;
const SavedTypeError = TypeError;
const SavedRangeError = RangeError;

/** @param {readonly number[]} values */
function sum(values) {
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i];
  return total;
}

/** @param {unknown} value @param {number} min @returns {value is number} */
const whole = (value, min) => isSafeInteger(value) && /** @type {number} */ (value) >= min;

/** The own field at `key`, or `fallback` when there is none, as a destructuring default would give.
 * @param {Reader} read @param {unknown} value @param {string} key @param {unknown} fallback */
function ownOr(read, value, key, fallback) {
  const found = read.own(value, key);
  return found === undefined ? fallback : found;
}

/** @param {Reader} read @param {unknown} column */
function prepareColumn(read, column) {
  if (!column) throw new SavedTypeError('table columns need headers');
  const header = read.own(column, 'header');
  const minWidth = ownOr(read, column, 'minWidth', 1), maxWidth = ownOr(read, column, 'maxWidth', MAX_WIDTH);
  const weight = ownOr(read, column, 'weight', 1), priority = ownOr(read, column, 'priority', 0);
  if (!whole(minWidth, 1) || !whole(maxWidth, minWidth)) throw new SavedRangeError('invalid column width limits');
  if (typeof weight !== 'number' || !isFinite(weight) || weight <= 0 || typeof priority !== 'number'
    || !isFinite(priority)) {
    throw new SavedRangeError('columns need a positive weight and finite priority');
  }
  return { header: prepareCell(read, header), minWidth, maxWidth, weight, priority };
}

/** @typedef {ReturnType<typeof prepareColumn>} PreparedColumn */

/** @template T, U @param {readonly T[]} list @param {(item: T, index: number) => U} fn @returns {U[]} */
function each(list, fn) {
  /** @type {U[]} */ const out = [];
  for (let i = 0; i < list.length; i++) put(out, i, fn(list[i], i));
  return out;
}

/** @param {PreparedColumn[]} columns @param {number[]} preferred @param {number} budget */
function allocate(columns, preferred, budget) {
  if (sum(preferred) <= budget) return preferred;
  const widths = each(columns, (column) => column.minWidth);
  // Higher priority first, input order within a priority.
  const order = each(columns, (_, i) => i);
  for (let i = 1; i < order.length; i++) {
    for (let j = i; j > 0 && columns[order[j]].priority > columns[order[j - 1]].priority; j--) {
      const moved = order[j];
      order[j] = order[j - 1];
      order[j - 1] = moved;
    }
  }
  const next = (/** @type {number} */ i) => widths[i] - columns[i].minWidth + 1;
  for (let left = budget - sum(widths); left > 0; left--) {
    let best = -1;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      if (widths[i] >= preferred[i]) continue;
      if (best >= 0 && columns[i].priority < columns[best].priority) break;
      // Assign the next cell by weighted share, retaining input order on ties.
      if (best < 0 || next(i) / next(best) < columns[i].weight / columns[best].weight) best = i;
    }
    if (best < 0) break;
    widths[best]++;
  }
  return widths;
}

/** @param {FittedCell[]} cells */
function countTruncated(cells) {
  let count = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i].truncated) count++;
  return count;
}

/** @param {FittedCell[]} cells */
function lineCount(cells) {
  let count = 0;
  for (let i = 0; i < cells.length; i++) count += cells[i].lines.length;
  return count;
}

/** @param {PreparedCell[][]} rows @param {PreparedColumn[]} columns @param {number} cols @param {number} padding */
function planCards(rows, columns, cols, padding) {
  const cardPadding = mathMin(padding, floor((cols - 3) / 2));
  const width = cols - 2 - 2 * cardPadding;
  const keys = each(columns, (column) => fitCell(column.header, width, true));
  const keyHeight = lineCount(keys);
  let truncatedCells = countTruncated(keys) * rows.length;
  const cards = each(rows, (row) => {
    const values = each(row, (cell) => fitCell(cell, width, true));
    truncatedCells += countTruncated(values);
    return { entries: each(values, (value, i) => ({ key: keys[i], value })), height: keyHeight + lineCount(values) };
  });
  const rowHeights = each(cards, (card) => card.height);
  return { mode: /** @type {const} */ ('cards'), boxWidth: cards.length ? cols : 0, padding: cardPadding,
    columnWidths: [], rowHeights, totalHeight: sum(rowHeights) + 2 * cards.length, truncatedCells, cards };
}

/**
 * Plan a terminal box from a rectangular array of data rows and one header per column.
 * Width limits and columnWidths are content cells. Padding applies to both sides of each cell.
 * A box uses one border cell at each edge and one separator between neighboring columns.
 * Columns grow from their minima toward their capped text widths. Higher priority grows first.
 * Equal priorities share growth by weight, with ties resolved in column order.
 * The terminal budget must be at least three cells. At up to 80 columns use cards if preferred widths do not fit.
 * At any width use cards if the minima do not fit. Cards stack each key above its value and wrap whole graphemes.
 * Table text clips each hard line with an ellipsis. Tabs use four spaces and controls use a replacement glyph.
 * rowHeights lists the content height of each data row or card. totalHeight includes the table header,
 * borders and horizontal rules between rows, or the two border rows of each card.
 * truncatedCells counts displayed cells or card entries' key/value parts once each, including headers.
 * @param {Readonly<Table>} table @param {{ cols?: number, padding?: number }} [options]
 */
export function planTuiTable(table, options = {}) {
  if (options === null) throw new SavedTypeError('terminal options must be an object');
  // One reader for the whole plan, so an object or list given twice is described once.
  const read = reader();
  const cols = ownOr(read, options, 'cols', 80), padding = ownOr(read, options, 'padding', 1);
  if (table === null || table === undefined) throw new SavedTypeError('a table needs columns and an array of rows');
  const columns = read.own(table, 'columns'), rows = read.own(table, 'rows');
  if (!whole(cols, 3) || !whole(padding, 0)) throw new SavedRangeError('invalid terminal width or padding');
  const columnCount = read.lengthOf(columns), rowCount = read.lengthOf(rows);
  if (columnCount < 1 || rowCount < 0) throw new SavedTypeError('a table needs columns and an array of rows');
  /** @type {PreparedColumn[]} */ const specs = [];
  for (let i = 0; i < columnCount; i++) put(specs, i, prepareColumn(read, read.own(columns, i)));
  const natural = each(specs, (spec) => spec.header.textWidth);
  /** @type {PreparedCell[][]} */ const body = [];
  for (let r = 0; r < rowCount; r++) {
    const row = read.own(rows, r);
    if (read.lengthOf(row) !== columnCount) throw new SavedTypeError('table rows must match the columns');
    /** @type {PreparedCell[]} */ const cells = [];
    for (let i = 0; i < columnCount; i++) {
      const prepared = prepareCell(read, read.own(row, i));
      natural[i] = mathMax(natural[i], prepared.textWidth);
      put(cells, i, prepared);
    }
    put(body, r, cells);
  }
  const overhead = columnCount * (1 + 2 * padding) + 1;
  const budget = cols - overhead;
  const preferred = each(specs, (spec, i) => mathMin(spec.maxWidth, mathMax(spec.minWidth, natural[i])));
  if (sum(each(specs, (spec) => spec.minWidth)) > budget || (cols <= 80 && sum(preferred) > budget)) {
    return planCards(body, specs, cols, padding);
  }

  const columnWidths = allocate(specs, preferred, budget);
  let truncatedCells = 0;
  const fitRow = (/** @type {PreparedCell[]} */ row) => {
    const cells = each(row, (cell, i) => fitCell(cell, columnWidths[i], false));
    truncatedCells += countTruncated(cells);
    let height = 1;
    for (let i = 0; i < cells.length; i++) height = mathMax(height, cells[i].lines.length);
    return { cells, height };
  };
  const header = fitRow(each(specs, (spec) => spec.header));
  const fittedRows = each(body, fitRow);
  const rowHeights = each(fittedRows, (row) => row.height);
  return { mode: /** @type {const} */ ('table'), boxWidth: overhead + sum(columnWidths), padding,
    columnWidths, rowHeights, totalHeight: header.height + sum(rowHeights) + fittedRows.length + 2,
    truncatedCells, header, rows: fittedRows };
}
