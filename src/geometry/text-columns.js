import { isDataRecord } from '../model/intent.js';
import { normalizeSurfaceId } from '../model/surface-id.js';
import { measureTextBlock } from './text-fit.js';

const EMAIL_WIDTH = 600;
const BREAKABLE_SPACE = /[^\S\u00a0\u2007\u202f]+/u;
const VISIBLE_WORD = /[^\s\p{Cc}\p{Cf}\p{M}]/u;
const HARD_BREAK = /[\n\r\u2028\u2029]/u;
const CELL_MEASURE = Object.freeze(/** @type {const} */ ({
  surface: 'tui', width: Number.MAX_SAFE_INTEGER, zoom: 1, copyScale: 1,
}));

/** @typedef {{ ch: number, words: number }} Line */
/** @typedef {{ x: number, width: number, measureCh: number }} Column */
/** @typedef {{ code: string, path: string, message: string, delta?: number }} Finding */

/** @param {unknown} value @param {string} path */
function record(value, path) {
  if (!isDataRecord(value) || Array.isArray(value)) throw new TypeError(`${path} must be a plain object`);
  return value;
}

/** @param {object} value @param {string | number} key @param {unknown} [fallback] @returns {unknown} */
function own(value, key, fallback) {
  const entry = Object.getOwnPropertyDescriptor(value, key);
  if (!entry) return fallback;
  if (!Object.hasOwn(entry, 'value')) throw new TypeError(`${key} must be an own data property`);
  return entry.value === undefined ? fallback : entry.value;
}

/** @template T @param {unknown} value @param {string} path @param {(entry: unknown, index: number) => T} read */
function list(value, path, read) {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    throw new TypeError(`${path} must be a plain array`);
  }
  const length = /** @type {number} */ (own(value, 'length'));
  const result = [];
  for (let i = 0; i < length; i++) {
    const entry = own(value, i);
    if (entry === undefined) throw new TypeError(`${path}[${i}] must be an own data value`);
    result.push(read(entry, i));
  }
  return /** @type {T[]} */ (result);
}

/** @param {unknown} value @param {string} key @param {boolean} [integer] @param {number} [min] */
function size(value, key, integer = false, min = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > Number.MAX_SAFE_INTEGER
    || (integer && !Number.isSafeInteger(value))) throw new RangeError(`invalid ${key}`);
  return value === 0 ? 0 : value;
}

/** @param {object} input */
function measureOptions(input) {
  const surface = normalizeSurfaceId(own(input, 'surface'));
  const cells = surface === 'tui';
  const width = size(own(input, 'width'), 'width', cells, Number.MIN_VALUE);
  const chWidth = size(own(input, 'chWidth', cells ? 1 : 8), 'chWidth', cells, Number.MIN_VALUE);
  if (cells && chWidth !== 1) throw new RangeError('one ch is one terminal cell');
  const minCh = size(own(input, 'minCh', 45), 'minCh', false, 1);
  const maxCh = size(own(input, 'maxCh', 75), 'maxCh', false, minCh);
  const target = size(own(input, 'targetCh', 60), 'targetCh', false, 1);
  const targetCh = Math.min(maxCh, Math.max(minCh, target));
  const sheetWidth = surface === 'email' ? Math.min(width, EMAIL_WIDTH) : width;
  const container = Object.freeze({ x: (width - sheetWidth) / 2, width: sheetWidth });
  return { surface, unit: cells ? /** @type {const} */ ('cell') : /** @type {const} */ ('px'),
    width, chWidth, minCh, targetCh, maxCh, container };
}

/** @param {number} width @param {number} chWidth */
function measure(width, chWidth) {
  const ch = width / chWidth;
  if (!Number.isFinite(ch)) throw new RangeError('measure exceeds the numeric range');
  return ch;
}

/** Allow for fractional pixel arithmetic at a shared boundary. Comparisons in cells are exact.
 * @param {number} value @param {number} limit @param {boolean} cells
 */
function exceeds(value, limit, cells) {
  const tolerance = cells ? 0 : 4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(limit));
  return value - limit > tolerance;
}

/**
 * Plan centered, equal-measure columns for {surface, width, chWidth?, minCh?, targetCh?, maxCh?, gutter?, maxColumns?}.
 * Web permits up to three columns at 1024px, two at 768px, and one below. Email stacks on a sheet up to 600px.
 * TUI permits up to three columns. Each candidate must fit its gutters and minimum measure, with one narrow column
 * as the fallback. Pick the measure nearest the target, then the widest occupied span, then the fewest columns.
 * Gutter and coordinates use surface units. Terminal tracks share leftover cells from the leading edge.
 * @param {unknown} request
 */
export function solveTextColumns(request) {
  const input = record(request, 'text column request');
  const options = measureOptions(input);
  const { surface, container, chWidth, minCh, targetCh, maxCh } = options;
  const cells = surface === 'tui';
  const wide = surface === 'web' && container.width >= 1024;
  const tablet = surface === 'web' && container.width >= 768;
  const limit = cells || wide ? 3 : tablet ? 2 : 1;
  const gutter = size(own(input, 'gutter', cells ? 3 : wide ? 24 : 16), 'gutter', cells);
  const maxColumns = Math.min(limit, size(own(input, 'maxColumns', limit), 'maxColumns', true, 1));
  const cap = cells ? Math.floor(maxCh) : maxCh * chWidth;
  let best = { count: 1, tracks: 0, span: 0, distance: Infinity };
  for (let count = 1; count <= maxColumns; count++) {
    const gaps = (count - 1) * gutter;
    const tracks = Math.min(container.width - gaps, cap * count);
    if (tracks <= 0) continue;
    const average = tracks / count;
    const smallest = cells ? Math.floor(average) : average;
    if (count > 1 && exceeds(minCh * chWidth, smallest, cells)) continue;
    const distance = Math.abs(measure(average, chWidth) - targetCh);
    const span = Math.min(container.width, tracks + gaps);
    if (distance < best.distance || (distance === best.distance && span > best.span)) {
      best = { count, tracks, span, distance };
    }
  }
  const average = best.tracks / best.count;
  const base = cells ? Math.floor(average) : average;
  const remainder = cells ? best.tracks % best.count : 0;
  const offset = (container.width - best.span) / 2;
  let x = container.x + (cells ? Math.floor(offset) : offset);
  /** @type {Readonly<Column>[]} */
  const columns = [];
  for (let i = 0; i < best.count; i++) {
    const width = base + Number(i < remainder);
    columns.push(Object.freeze({ x, width, measureCh: measure(width, chWidth) }));
    if (i + 1 < best.count) x += width + gutter;
  }
  return Object.freeze({ ...options, gutter: best.count > 1 ? gutter : 0, columns: Object.freeze(columns) });
}

/** @param {unknown} value @param {number} index @param {boolean} cells @returns {Readonly<Line>} */
function readLine(value, index, cells) {
  if (typeof value === 'string') {
    if (HARD_BREAK.test(value)) throw new TypeError(`lines[${index}] must contain one composed line`);
    const ch = measureTextBlock(value, CELL_MEASURE).requiredWidth;
    const words = value.split(BREAKABLE_SPACE).filter((word) => VISIBLE_WORD.test(word)).length;
    return Object.freeze({ ch, words });
  }
  const line = record(value, `lines[${index}]`);
  const ch = size(own(line, 'ch'), 'line ch', cells);
  const words = size(own(line, 'words'), 'line words', true);
  if (words && !ch) throw new RangeError('a line with words needs positive measure');
  return Object.freeze({ ch, words });
}

/**
 * Audit {surface, width, chWidth?, minCh?, targetCh?, maxCh?, columns} or the output of solveTextColumns.
 * Each column supplies {x, width, lines?}. Lines are composed strings or measured {ch, words} records.
 * Omitted lines leave content unaudited. An empty list describes an explicitly empty column.
 * String measures use the synthetic grapheme advances of text-fit. Use measured records for actual font metrics.
 * Orphans are final one-word lines and trailing empty or lone lines after populated columns.
 * Column spill and overflow beyond the containing sheet or viewport are reported in surface units.
 * @param {unknown} request
 */
export function auditTextMeasure(request) {
  const input = record(request, 'text measure request');
  const options = measureOptions(input);
  const { container, chWidth, minCh, maxCh, surface } = options;
  const cells = surface === 'tui';
  const columns = list(own(input, 'columns'), 'columns', (entry, index) => {
    const column = record(entry, `columns[${index}]`);
    const x = size(own(column, 'x'), 'column x', cells, -Number.MAX_SAFE_INTEGER);
    const width = size(own(column, 'width'), 'column width', cells, Number.MIN_VALUE);
    const inputLines = own(column, 'lines');
    const lines = inputLines === undefined ? null
      : Object.freeze(list(inputLines, 'lines', (line, i) => readLine(line, i, cells)));
    return Object.freeze({ x, width, measureCh: measure(width, chWidth), lines });
  });
  if (columns.length === 0) throw new TypeError('columns must contain at least one column');
  const lastPopulated = columns.findLastIndex(({ lines }) => lines?.some(({ words }) => words > 0));
  /** @type {Readonly<Finding>[]} */
  const findings = [];
  let precedingLines = 0;
  for (const [index, column] of columns.entries()) {
    const { x, width, measureCh, lines } = column;
    const path = `columns[${index}]`;
    if (exceeds(measureCh, maxCh, cells)) {
      findings.push(Object.freeze({ code: 'measure-too-wide', path, message: 'column exceeds maximum measure' }));
    }
    if (exceeds(minCh, measureCh, cells)) {
      findings.push(Object.freeze({ code: 'measure-too-narrow', path, message: 'column is below minimum measure' }));
    }
    const inspect = auditLines(lines ?? [], width, chWidth, maxCh, cells, path, findings);
    const { widest, populated, lastWords, lastLine } = inspect;
    if (lastWords === 1 && (populated > 1 || precedingLines > 0)) {
      findings.push(Object.freeze({ code: 'orphan-word', path: `${path}.lines[${lastLine}]`,
        message: 'a single word occupies the final line' }));
    }
    if (lines && index >= lastPopulated && precedingLines > 0
      && (populated === 0 || (populated === 1 && (lastWords === 1 || precedingLines > 1)))) {
      findings.push(Object.freeze({ code: 'orphan-column', path, message: 'trailing column has too little text' }));
    }
    precedingLines = Math.max(precedingLines, populated);
    const right = x + Math.max(width, widest * chWidth);
    const edge = container.x + container.width;
    const delta = Math.max(container.x - x, exceeds(right, edge, cells) ? right - edge : 0);
    if (delta > 0) {
      findings.push(Object.freeze({ code: 'horizontal-overflow', path, delta,
        message: 'column or text extends past its container' }));
    }
  }
  return Object.freeze({ ...options, columns: Object.freeze(columns), findings: Object.freeze(findings) });
}

/** @param {readonly Readonly<Line>[]} lines @param {number} width @param {number} chWidth
 * @param {number} maxCh @param {boolean} cells @param {string} path @param {Readonly<Finding>[]} findings
 */
function auditLines(lines, width, chWidth, maxCh, cells, path, findings) {
  let widest = 0, populated = 0, lastWords = 0, lastLine = -1;
  for (const [index, { ch, words }] of lines.entries()) {
    const at = `${path}.lines[${index}]`;
    widest = Math.max(widest, ch);
    if (words > 0) {
      populated += 1;
      lastWords = words;
      lastLine = index;
    }
    if (exceeds(ch, maxCh, cells)) {
      findings.push(Object.freeze({ code: 'measure-too-wide', path: at, message: 'line exceeds maximum measure' }));
    }
    const advance = ch * chWidth;
    if (exceeds(advance, width, cells)) {
      findings.push(Object.freeze({ code: 'column-overflow', path: at, delta: advance - width,
        message: 'line extends past its column' }));
    }
  }
  return { widest, populated, lastWords, lastLine };
}
