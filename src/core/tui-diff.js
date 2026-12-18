import { isTier1Surface } from '../model/surface-id.js';
// Inputs are copied as own JSON data with built-ins taken at load: no getter, trap `get` or prototype runs.

/** @typedef {Readonly<{ cols: number, rows: number }>} Viewport @typedef {{ row: number, col: number }} CellPoint */
/** @typedef {string | Readonly<{ glyph: string } & Record<string, unknown>>} Cell */
/** @typedef {Readonly<Record<string, unknown> & { focus?: CellPoint | null }>} Metadata */
/** @typedef {Metadata & Readonly<{ viewport: Viewport, cells: readonly (readonly Cell[])[] }>} TuiFrame */
/** @typedef {{ viewport: Viewport, runs: readonly (CellPoint & { cells: readonly Cell[] })[], metadata?: Metadata }}
 *   TuiPatch */

const GLOBAL = globalThis, R = GLOBAL.Reflect, apply = R.apply, construct = R.construct, define = R.defineProperty;
const describe = R.getOwnPropertyDescriptor, protoOf = R.getPrototypeOf, ownKeys = R.ownKeys, O = GLOBAL.Object;
const hasOwn = O.hasOwn, OBJECT = O.prototype, ARRAY = GLOBAL.Array.prototype, isArray = GLOBAL.Array.isArray;
const isSafe = GLOBAL.Number.isSafeInteger, isFinite = GLOBAL.Number.isFinite, SavedMap = GLOBAL.Map;
const mapGet = SavedMap.prototype.get, mapSet = SavedMap.prototype.set, TypeErr = GLOBAL.TypeError;
const RangeErr = GLOBAL.RangeError, call = (f, self, ...args) => apply(f, self, args);
const list = (v) => call(isArray, 0, v), safe = (v) => call(isSafe, 0, v), keysOf = (v) => call(ownKeys, 0, v);
const has = (v, key) => call(hasOwn, 0, v, key), isRecord = (v) => v !== null && typeof v === 'object' && !list(v);
const own = (v, key) => /** @type {any} */ (has(v, key) ? v[key] : undefined);
const put = (to, key, value) => call(define, 0, to, key,
  { __proto__: null, value, enumerable: true, writable: true, configurable: true });
const inBounds = (v, limit) => typeof v === 'number' && safe(v) && v >= 0 && v < limit;
const fail = (E, message) => { throw construct(E, [message]); };
const invalid = (path, message) => fail(TypeErr, `${path}: ${message}`);
const ACYCLIC = 'expected acyclic JSON data', DENSE = 'expected a dense list';
const isCell = (v) => typeof v === 'string' || (isRecord(v) && typeof own(v, 'glyph') === 'string');
const match = (a, b) => a.cols === b.cols && a.rows === b.rows || fail(RangeErr, 'TUI viewport dimensions differ');

function look(value, key, path) {
  try {
    return key === null ? { items: list(value), proto: call(protoOf, 0, value), keys: keysOf(value) }
      : call(describe, 0, value, key);
  } catch {
    return invalid(path, 'cannot be read as JSON data');
  }
}

// `memo` holds one copy per shared object, null while it is copied, so a cycle is refused.
function copy(value, path, memo) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && call(isFinite, 0, value)) return value === 0 ? 0 : value;
  const done = typeof value === 'object' ? call(mapGet, memo, value) : null;
  if (done) return done;
  const { items, proto, keys } = done === null ? invalid(path, ACYCLIC) : look(value, null, path);
  if (items ? proto !== ARRAY : proto !== OBJECT && proto !== null) invalid(path, ACYCLIC);
  const length = items ? own(look(value, 'length', path) ?? {}, 'value') : 0;
  if (items && (!safe(length) || length < 0 || keys.length !== length + 1)) invalid(path, DENSE);
  call(mapSet, memo, value, null);
  const out = items ? [] : {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i], index = typeof key === 'string' ? +key : NaN;
    if (typeof key !== 'string') invalid(path, 'expected string keys');
    if (items && key === 'length') continue;
    if (items && !(inBounds(index, length) && `${index}` === key)) invalid(path, DENSE);
    const entry = look(value, key, path);
    if (entry?.enumerable !== true || !has(entry, 'value')) invalid(path, 'expected enumerable data properties');
    put(out, key, copy(entry.value, `${path}.${key}`, memo));
  }
  call(mapSet, memo, value, out);
  return out;
}

function same(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || list(a) !== list(b)) return false;
  const keys = keysOf(a);
  if (keys.length !== keysOf(b).length) return false;
  for (let i = 0; i < keys.length; i++) if (!has(b, keys[i]) || !same(a[keys[i]], b[keys[i]])) return false;
  return true;
}

function slice(items, start, end, out = []) {
  for (let i = start; i < end; i++) put(out, i - start, items[i]);
  return out;
}

function checkPoint(value, { cols, rows }, path) {
  if (!isRecord(value)) invalid(path, 'expected a cell coordinate');
  if (!inBounds(own(value, 'row'), rows) || !inBounds(own(value, 'col'), cols))
    fail(RangeErr, `${path}: coordinate is outside the viewport`);
}

function checkMetadata(metadata, viewport, path) {
  const focus = own(metadata, 'focus'), selection = own(metadata, 'selection'), surface = own(metadata, 'surface');
  if (focus != null) checkPoint(focus, viewport, `${path}.focus`);
  if (selection != null) {
    if (!isRecord(selection)) invalid(`${path}.selection`, 'expected anchor and focus coordinates');
    checkPoint(own(selection, 'anchor'), viewport, `${path}.selection.anchor`);
    checkPoint(own(selection, 'focus'), viewport, `${path}.selection.focus`);
  }
  if (surface !== undefined && !isTier1Surface(surface)) invalid(`${path}.surface`, 'expected a Tier-1 surface ID');
}

function isLine(line, cols) {
  if (!list(line) || line.length !== cols) return false;
  for (let i = 0; i < cols; i++) if (!isCell(line[i])) return false;
  return true;
}

function read(input, path) {
  const data = copy(input, path, construct(SavedMap, [])), size = isRecord(data) ? own(data, 'viewport') : null;
  if (!isRecord(data)) invalid(path, `expected a TUI ${path === 'patch' ? path : 'frame'}`);
  const cols = isRecord(size) ? own(size, 'cols') : 0, rows = isRecord(size) ? own(size, 'rows') : 0;
  if (keysOf(isRecord(size) ? size : {}).length !== 2 || !inBounds(cols, 1 / 0) || !inBounds(rows, 1 / 0)
    || !cols || !rows || !safe(cols * rows))
    fail(RangeErr, `${path}.viewport: expected positive integer viewport dimensions with a safe cell count`);
  return { data, viewport: { cols, rows } };
}

function readFrame(input, path) {
  const { data: frame, viewport } = read(input, path), cells = own(frame, 'cells');
  if (!list(cells) || cells.length !== viewport.rows)
    invalid(`${path}.cells`, 'expected the grid height to match the viewport');
  for (let row = 0; row < cells.length; row++) if (!isLine(cells[row], viewport.cols))
    invalid(`${path}.cells[${row}]`, 'expected one cell per column, each a string or a record with a glyph');
  const { viewport: _size, cells: _cells, ...metadata } = frame;
  checkMetadata(metadata, viewport, path);
  return { viewport, cells, metadata };
}

function readPatch(input) {
  const { data, viewport } = read(input, 'patch'), runs = own(data, 'runs'), metadata = own(data, 'metadata');
  if (!list(runs)) invalid('patch.runs', 'expected a list of cell runs');
  for (let index = 0, lastRow = -1, lastEnd = 0; index < runs.length; index++) {
    const path = `patch.runs[${index}]`, run = runs[index], cells = isRecord(run) ? own(run, 'cells') : null;
    if (!list(cells) || !cells.length || !isLine(cells, cells.length)) invalid(path, 'expected a nonempty cell run');
    const row = own(run, 'row'), col = own(run, 'col');
    if (!inBounds(row, viewport.rows) || !inBounds(col, viewport.cols) || cells.length > viewport.cols - col)
      fail(RangeErr, `${path}: run is outside the viewport`);
    if (row < lastRow || (row === lastRow && col <= lastEnd))
      invalid(path, 'runs must be in row order with at least one untouched cell between runs on a row');
    lastRow = row;
    lastEnd = col + cells.length;
  }
  if (metadata !== undefined) {
    if (!isRecord(metadata) || has(metadata, 'viewport') || has(metadata, 'cells'))
      invalid('patch.metadata', 'expected frame metadata');
    checkMetadata(metadata, viewport, 'patch.metadata');
  }
  return { viewport, runs, metadata };
}

/** Maximal runs of changed cells, row-major; other frame keys are metadata. @param {TuiFrame} prevFrame
 * @param {TuiFrame} nextFrame @returns {TuiPatch} */
export function diffTuiFrames(prevFrame, nextFrame) {
  const prev = readFrame(prevFrame, 'prevFrame'), next = readFrame(nextFrame, 'nextFrame'), { viewport } = next;
  const runs = [];
  match(prev.viewport, viewport);
  for (let row = 0; row < viewport.rows; row++) {
    const before = prev.cells[row], after = next.cells[row];
    for (let col = 0; col < viewport.cols;) {
      if (same(before[col], after[col]) && ++col) continue;
      const start = col++;
      while (col < viewport.cols && !same(before[col], after[col])) col++;
      put(runs, runs.length, { row, col: start, cells: slice(after, start, col) });
    }
  }
  return same(prev.metadata, next.metadata) ? { viewport, runs } : { viewport, runs, metadata: next.metadata };
}

/** A new frame; a patch's metadata replaces it all. @param {TuiFrame} prevFrame @param {TuiPatch} patch */
export function applyTuiPatch(prevFrame, patch) {
  const prev = readFrame(prevFrame, 'prevFrame'), { viewport, runs, metadata } = readPatch(patch), rows = [];
  match(prev.viewport, viewport);
  for (let row = 0; row < viewport.rows; row++) put(rows, row, slice(prev.cells[row], 0, viewport.cols));
  for (let index = 0; index < runs.length; index++) {
    const { row, col, cells } = runs[index];
    for (let i = 0; i < cells.length; i++) put(rows[row], col + i, cells[i]);
  }
  return { ...(metadata ?? prev.metadata), viewport, cells: rows };
}

/** @param {TuiPatch} patch */
export function summarizeTuiDiff(patch) {
  const { viewport, runs, metadata } = readPatch(patch), metadataChanged = metadata !== undefined;
  let changedCells = 0, changedRows = 0;
  for (let index = 0; index < runs.length; index++) {
    changedCells += runs[index].cells.length;
    if (!index || runs[index].row !== runs[index - 1].row) changedRows++;
  }
  return { totalCells: viewport.cols * viewport.rows, changedCells, changedRows, runCount: runs.length,
    metadataChanged, empty: runs.length === 0 && !metadataChanged };
}
