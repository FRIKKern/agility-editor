import { copyData, isDataRecord } from '../model/intent.js';
import { isTier1Surface } from '../model/surface-id.js';

/** @typedef {Readonly<{ cols: number, rows: number }>} Viewport */
/** @typedef {Readonly<{ row: number, col: number }>} CellPoint */
/** @typedef {Readonly<{ anchor: CellPoint, focus: CellPoint }>} Selection */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} Surface */
/** @typedef {string | Readonly<{ glyph: string } & Record<string, unknown>>} Cell */
/** @typedef {Readonly<Record<string, unknown> & {
 *   focus?: CellPoint | null, selection?: Selection | null, surface?: Surface
 * }>} Metadata */
/** @typedef {Metadata & Readonly<{ viewport: Viewport, cells: readonly (readonly Cell[])[] }>} TuiFrame */
/** @typedef {Readonly<CellPoint & { cells: readonly Cell[] }>} CellRun */
/** @typedef {Readonly<{ viewport: Viewport, runs: readonly CellRun[], metadata?: Metadata }>} TuiPatch */

/** @param {string} path @param {string} message @returns {never} */
function invalid(path, message) {
  throw new TypeError(`${path}: ${message}`);
}

/** @param {unknown} value @returns {value is number} */
function positiveInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** @param {unknown} value @param {string} path @returns {Viewport} */
function readViewport(value, path) {
  if (!isDataRecord(value) || Object.keys(value).length !== 2
    || !positiveInteger(value.cols) || !positiveInteger(value.rows) || !Number.isSafeInteger(value.cols * value.rows)) {
    throw new RangeError(`${path}: expected positive integer viewport dimensions with a safe cell count`);
  }
  return { cols: value.cols, rows: value.rows };
}

/** @param {Viewport} before @param {Viewport} after */
function matchViewports(before, after) {
  if (before.cols !== after.cols || before.rows !== after.rows) throw new RangeError('TUI viewport dimensions differ');
}

/** @param {unknown} value @param {number} limit @returns {value is number} */
function inBounds(value, limit) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value < limit;
}

/** @param {unknown} value @param {Viewport} viewport @param {string} path */
function checkPoint(value, { cols, rows }, path) {
  if (!isDataRecord(value)) invalid(path, 'expected a cell coordinate');
  if (!inBounds(value.row, rows) || !inBounds(value.col, cols)) {
    throw new RangeError(`${path}: coordinate is outside the viewport`);
  }
}

/** @param {Record<string, unknown>} metadata @param {Viewport} viewport @param {string} path */
function checkMetadata(metadata, viewport, path) {
  const { focus, selection, surface } = metadata;
  if (focus != null) checkPoint(focus, viewport, `${path}.focus`);
  if (selection != null) {
    if (!isDataRecord(selection)) invalid(`${path}.selection`, 'expected anchor and focus coordinates');
    checkPoint(selection.anchor, viewport, `${path}.selection.anchor`);
    checkPoint(selection.focus, viewport, `${path}.selection.focus`);
  }
  if (surface !== undefined && !isTier1Surface(surface)) invalid(`${path}.surface`, 'expected a Tier-1 surface ID');
}

/** @param {unknown} value @returns {value is Cell} */
function isCell(value) {
  return typeof value === 'string' || (isDataRecord(value) && typeof value.glyph === 'string');
}

/** @param {unknown} input @param {string} path */
function readFrame(input, path) {
  const frame = copyData(input, path, invalid);
  if (!isDataRecord(frame)) invalid(path, 'expected a TUI frame');
  const { viewport: size, cells, ...metadata } = frame;
  const viewport = readViewport(size, `${path}.viewport`);
  if (!Array.isArray(cells) || cells.length !== viewport.rows) {
    invalid(`${path}.cells`, 'expected the grid height to match the viewport');
  }
  for (const [row, line] of cells.entries()) {
    if (!Array.isArray(line) || line.length !== viewport.cols || !line.every(isCell)) {
      invalid(`${path}.cells[${row}]`, 'expected one cell per column, each a string or a record with a glyph');
    }
  }
  checkMetadata(metadata, viewport, path);
  return { viewport, cells: /** @type {Cell[][]} */ (cells), metadata: /** @type {Metadata} */ (metadata) };
}

/** @param {unknown} input */
function readPatch(input) {
  const patch = copyData(input, 'patch', invalid);
  if (!isDataRecord(patch)) invalid('patch', 'expected a TUI patch');
  const { runs, metadata } = patch;
  const viewport = readViewport(patch.viewport, 'patch.viewport');
  if (!Array.isArray(runs)) invalid('patch.runs', 'expected a list of cell runs');
  let lastRow = -1, lastEnd = 0;
  for (const [index, run] of runs.entries()) {
    const path = `patch.runs[${index}]`;
    if (!isDataRecord(run) || !Array.isArray(run.cells) || !run.cells.length || !run.cells.every(isCell)) {
      invalid(path, 'expected a nonempty cell run');
    }
    const { row, col, cells } = run;
    if (!inBounds(row, viewport.rows) || !inBounds(col, viewport.cols) || cells.length > viewport.cols - col) {
      throw new RangeError(`${path}: run is outside the viewport`);
    }
    if (row < lastRow || (row === lastRow && col <= lastEnd)) {
      invalid(path, 'runs must be in row order with at least one untouched cell between runs on a row');
    }
    lastRow = row;
    lastEnd = col + cells.length;
  }
  if (metadata !== undefined) {
    if (!isDataRecord(metadata) || Object.hasOwn(metadata, 'viewport') || Object.hasOwn(metadata, 'cells')) {
      invalid('patch.metadata', 'expected frame metadata');
    }
    checkMetadata(metadata, viewport, 'patch.metadata');
  }
  return /** @type {TuiPatch} */ ({ viewport, runs, metadata });
}

// copyData sorts record keys. Cell styling and metadata compare by value even across independent snapshots.
const equalData = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** @param {Cell} a @param {Cell} b */
const equalCell = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && equalData(a, b));

/**
 * Diff resolved rectangular cell grids using zero-based row and column coordinates. Each entry owns one cell.
 * Frames use plain JSON data. Additional frame properties travel as metadata, including the original surface ID.
 * Runs contain exactly the changed cells, grouped into maximal horizontal spans in row-major order.
 * When present, patch.metadata replaces all frame metadata. Omission leaves the existing metadata in place.
 * @param {TuiFrame} prevFrame @param {TuiFrame} nextFrame @returns {TuiPatch}
 */
export function diffTuiFrames(prevFrame, nextFrame) {
  const prev = readFrame(prevFrame, 'prevFrame');
  const next = readFrame(nextFrame, 'nextFrame');
  const { viewport } = next;
  matchViewports(prev.viewport, viewport);

  /** @type {CellRun[]} */ const runs = [];
  for (let row = 0; row < viewport.rows; row++) {
    const before = prev.cells[row], after = next.cells[row];
    let col = 0;
    while (col < viewport.cols) {
      if (equalCell(before[col], after[col])) {
        col++;
        continue;
      }
      const start = col++;
      while (col < viewport.cols && !equalCell(before[col], after[col])) col++;
      runs.push({ row, col: start, cells: after.slice(start, col) });
    }
  }
  return equalData(prev.metadata, next.metadata) ? { viewport, runs } : { viewport, runs, metadata: next.metadata };
}

/** Apply a patch to a matching viewport and return a detached frame.
 * @param {TuiFrame} prevFrame @param {TuiPatch} patch
 */
export function applyTuiPatch(prevFrame, patch) {
  const prev = readFrame(prevFrame, 'prevFrame');
  const { viewport, runs, metadata } = readPatch(patch);
  matchViewports(prev.viewport, viewport);
  for (const { row, col, cells } of runs) {
    for (let i = 0; i < cells.length; i++) prev.cells[row][col + i] = cells[i];
  }
  return { ...(metadata ?? prev.metadata), viewport, cells: prev.cells };
}

/** Count cell writes, rows, and runs directly from a patch. Metadata can change with zero cell writes.
 * @param {TuiPatch} patch
 */
export function summarizeTuiDiff(patch) {
  const { viewport, runs, metadata } = readPatch(patch);
  let changedCells = 0, changedRows = 0, lastRow = -1;
  for (const { row, cells } of runs) {
    changedCells += cells.length;
    if (row !== lastRow) changedRows++;
    lastRow = row;
  }
  const metadataChanged = metadata !== undefined;
  return { totalCells: viewport.cols * viewport.rows, changedCells, changedRows, runCount: runs.length,
    metadataChanged, empty: runs.length === 0 && !metadataChanged };
}
