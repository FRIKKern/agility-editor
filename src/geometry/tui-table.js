import { measureTextBlock } from './text-fit.js';

/** @typedef {{ text: string, binding?: unknown, field?: unknown }} CellText */
/** @typedef {string | Readonly<CellText>} Cell */
/** @typedef {{ header: Cell, minWidth?: number, maxWidth?: number, weight?: number, priority?: number }} Column */
/** @typedef {{ columns: readonly Readonly<Column>[], rows: readonly (readonly Cell[])[] }} Table */
/** @typedef {CellText & { lines: string[], textWidth: number, truncated: boolean }} FittedCell */

const GRAPHEMES = new Intl.Segmenter('und', { granularity: 'grapheme' });
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/u;
// Supplement the shared measurement with historic East Asian scripts and enclosed ideographs.
const EXTRA_WIDE = /^[\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}]/u;
const ELLIPSIS = '…';

/** @param {number[]} values */
const sum = (values) => values.reduce((total, value) => total + value, 0);

/** @param {number} value @param {number} min */
const whole = (value, min) => Number.isSafeInteger(value) && value >= min;

/** @param {string} segment */
function glyphWidth(segment) {
  if (/^[\x20-\x7e]$/u.test(segment)) return 1;
  // Text fit folds spacing for prose. Tables keep every space, including the fullwidth form.
  if (segment.startsWith('\u3000') || EXTRA_WIDE.test(segment)) return 2;
  if (/^\p{Zs}/u.test(segment)) return 1;
  return measureTextBlock(segment, { surface: 'tui' }).requiredWidth;
}

/** @param {Cell} cell */
function prepareCell(cell) {
  const source = typeof cell === 'string' ? { text: cell } : cell;
  if (typeof source?.text !== 'string') throw new TypeError('table cells need text');
  const lines = source.text.split(LINE_BREAK).map((line) => {
    const display = line.replace(/\t/g, '    ').replace(/[\p{Cc}\p{Bidi_Control}]/gu, '\ufffd');
    const glyphs = Array.from(GRAPHEMES.segment(display), ({ segment }) => ({ segment, width: glyphWidth(segment) }));
    const width = glyphs.reduce((total, glyph) => total + glyph.width, 0);
    return { glyphs, width };
  });
  const textWidth = lines.reduce((max, line) => Math.max(max, line.width), 0);
  return { source, lines, textWidth };
}

/** @typedef {ReturnType<typeof prepareCell>} PreparedCell */

/** @param {PreparedCell} cell @param {number} width @param {boolean} wrap @returns {FittedCell} */
function fitCell(cell, width, wrap) {
  const lines = [];
  let truncated = false;
  for (const line of cell.lines) {
    const limit = !wrap && line.width > width ? width - 1 : width;
    let text = '';
    let used = 0;
    for (const glyph of line.glyphs) {
      if (used + glyph.width > limit) {
        if (!wrap) {
          text += ELLIPSIS;
          truncated = true;
          break;
        }
        if (used) {
          lines.push(text);
          text = '';
          used = 0;
        }
      }
      if (glyph.width > width) {
        text += ELLIPSIS;
        used += 1;
        truncated = true;
      } else {
        text += glyph.segment;
        used += glyph.width;
      }
    }
    lines.push(text);
  }
  return { ...cell.source, lines, textWidth: cell.textWidth, truncated };
}

/** @param {Readonly<Column>} column */
function prepareColumn(column) {
  if (!column) throw new TypeError('table columns need headers');
  const { header, minWidth = 1, maxWidth = Number.MAX_SAFE_INTEGER, weight = 1, priority = 0 } = column;
  if (!whole(minWidth, 1) || !whole(maxWidth, minWidth)) throw new RangeError('invalid column width limits');
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(priority)) {
    throw new RangeError('columns need a positive weight and finite priority');
  }
  return { header: prepareCell(header), minWidth, maxWidth, weight, priority };
}

/** @typedef {ReturnType<typeof prepareColumn>} PreparedColumn */

/** @param {PreparedColumn[]} columns @param {number[]} preferred @param {number} budget */
function allocate(columns, preferred, budget) {
  if (sum(preferred) <= budget) return preferred;
  const widths = columns.map(({ minWidth }) => minWidth);
  const order = widths.map((_, i) => i).sort((a, b) => columns[b].priority - columns[a].priority || a - b);
  const next = (i) => widths[i] - columns[i].minWidth + 1;
  for (let left = budget - sum(widths); left > 0; left--) {
    let best = -1;
    for (const i of order) {
      if (widths[i] >= preferred[i]) continue;
      if (best >= 0 && columns[i].priority < columns[best].priority) break;
      // Assign the next cell by weighted share, retaining input order on ties.
      if (best < 0 || next(i) / next(best) < columns[i].weight / columns[best].weight) best = i;
    }
    widths[best]++;
  }
  return widths;
}

/** @param {FittedCell[]} cells */
function countTruncated(cells) {
  return cells.reduce((count, { truncated }) => count + Number(truncated), 0);
}

/** @param {PreparedCell[][]} rows @param {PreparedColumn[]} columns @param {number} cols @param {number} padding */
function planCards(rows, columns, cols, padding) {
  const cardPadding = Math.min(padding, Math.floor((cols - 3) / 2));
  const width = cols - 2 - 2 * cardPadding;
  const keys = columns.map(({ header }) => fitCell(header, width, true));
  const keyHeight = sum(keys.map(({ lines }) => lines.length));
  let truncatedCells = countTruncated(keys) * rows.length;
  const cards = rows.map((row) => {
    const values = row.map((cell) => fitCell(cell, width, true));
    truncatedCells += countTruncated(values);
    return { entries: values.map((value, i) => ({ key: keys[i], value })),
      height: keyHeight + sum(values.map(({ lines }) => lines.length)) };
  });
  const rowHeights = cards.map(({ height }) => height);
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
export function planTuiTable({ columns, rows }, { cols = 80, padding = 1 } = {}) {
  if (!whole(cols, 3) || !whole(padding, 0)) throw new RangeError('invalid terminal width or padding');
  if (!Array.isArray(columns) || !columns.length || !Array.isArray(rows)) {
    throw new TypeError('a table needs columns and an array of rows');
  }
  const specs = Array.from(columns, prepareColumn);
  const natural = specs.map(({ header }) => header.textWidth);
  const body = Array.from(rows, (row) => {
    if (!Array.isArray(row) || row.length !== specs.length) throw new TypeError('table rows must match the columns');
    return Array.from(row, (cell, i) => {
      const prepared = prepareCell(cell);
      natural[i] = Math.max(natural[i], prepared.textWidth);
      return prepared;
    });
  });
  const overhead = specs.length * (1 + 2 * padding) + 1;
  const budget = cols - overhead;
  const preferred = specs.map(({ minWidth, maxWidth }, i) => Math.min(maxWidth, Math.max(minWidth, natural[i])));
  if (sum(specs.map(({ minWidth }) => minWidth)) > budget || (cols <= 80 && sum(preferred) > budget)) {
    return planCards(body, specs, cols, padding);
  }

  const columnWidths = allocate(specs, preferred, budget);
  let truncatedCells = 0;
  const fitRow = (/** @type {PreparedCell[]} */ row) => {
    const cells = row.map((cell, i) => fitCell(cell, columnWidths[i], false));
    truncatedCells += countTruncated(cells);
    const height = cells.reduce((max, { lines }) => Math.max(max, lines.length), 1);
    return { cells, height };
  };
  const header = fitRow(specs.map((spec) => spec.header));
  const fittedRows = body.map(fitRow);
  const rowHeights = fittedRows.map(({ height }) => height);
  return { mode: /** @type {const} */ ('table'), boxWidth: overhead + sum(columnWidths), padding,
    columnWidths, rowHeights, totalHeight: header.height + sum(rowHeights) + fittedRows.length + 2,
    truncatedCells, header, rows: fittedRows };
}
