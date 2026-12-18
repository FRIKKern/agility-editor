import { isTier1Surface } from '../model/surface-id.js';
// Inputs are copied as own JSON data with built-ins saved at load: no getter, trap `get` or prototype runs.

/** @typedef {Readonly<{ cols: number, rows: number }>} Viewport */
/** @typedef {Readonly<{ row: number, col: number }>} CellPoint */
/** @typedef {Readonly<{ anchor: CellPoint, focus: CellPoint }>} Selection */
/** @typedef {import('../model/surface-id.js').SurfaceIdInput} Surface */
/** @typedef {string | Readonly<{ glyph: string } & Record<string, unknown>>} Cell */
/** @typedef {Readonly<Record<string, unknown> & { focus?: CellPoint | null, selection?: Selection | null,
 *   surface?: Surface }>} Metadata */
/** @typedef {Metadata & Readonly<{ viewport: Viewport, cells: readonly (readonly Cell[])[] }>} TuiFrame */
/** @typedef {Readonly<CellPoint & { cells: readonly Cell[] }>} CellRun */
/** @typedef {Readonly<{ viewport: Viewport, runs: readonly CellRun[], metadata?: Metadata }>} TuiPatch */

const GLOBAL = globalThis, R = GLOBAL.Reflect, apply = R.apply, construct = R.construct, define = R.defineProperty;
const describe = R.getOwnPropertyDescriptor, protoOf = R.getPrototypeOf, ownKeys = R.ownKeys, O = GLOBAL.Object;
const hasOwn = O.hasOwn, OBJECT = O.prototype, ARRAY = GLOBAL.Array.prototype, isArray = GLOBAL.Array.isArray;
const isSafe = GLOBAL.Number.isSafeInteger, Maps = GLOBAL.Map;
const mapGet = Maps.prototype.get, mapSet = Maps.prototype.set, TypeErr = GLOBAL.TypeError;
const RangeErr = GLOBAL.RangeError, call = (f, self, ...args) => apply(f, self, args);
const list = (v) => call(isArray, 0, v), safe = (v) => call(isSafe, 0, v), keysOf = (v) => call(ownKeys, 0, v);
const has = (v, key) => call(hasOwn, 0, v, key), isRec = (v) => v !== null && typeof v === 'object' && !list(v);
const own = (v, key) => has(v, key) ? v[key] : undefined;
const put = (to, key, value) => call(define, 0, to, key,
  { __proto__: null, value, enumerable: true, writable: true, configurable: true });
const inside = (v, limit) => typeof v === 'number' && safe(v) && v >= 0 && v < limit;
const fail = (E, m) => { throw construct(E, [m]); };
const bad = (path, m) => fail(TypeErr, `${path}: ${m}`), far = (m) => fail(RangeErr, m);
const DENSE = 'expected a dense list';
const isCell = (v) => typeof v === 'string' || (isRec(v) && typeof own(v, 'glyph') === 'string');
const match = (a, b) => a.cols === b.cols && a.rows === b.rows || far('TUI viewport dimensions differ');

function look(value, key, path) {
  try {
    return key === null ? [list(value), call(protoOf, 0, value), keysOf(value)] : call(describe, 0, value, key);
  } catch { return bad(path, 'cannot be read as JSON data'); }
}

// One copy per shared object; null marks one being copied, so a cycle is refused.
function copy(value, path, memo) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && value - value === 0) return value === 0 ? 0 : value;
  const done = typeof value === 'object' ? call(mapGet, memo, value) : null;
  if (done) return done;
  const fact = done === null ? [] : look(value, null, path), items = fact[0], keys = fact[2];
  if (done === null || (items ? fact[1] !== ARRAY : fact[1] !== OBJECT && fact[1] !== null))
    bad(path, 'expected acyclic JSON data');
  const length = items ? own(look(value, 'length', path) ?? {}, 'value') : 0;
  if (items && (!safe(length) || length < 0 || keys.length !== length + 1)) bad(path, DENSE);
  call(mapSet, memo, value, null);
  const out = items ? [] : {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (typeof key !== 'string') bad(path, 'expected string keys');
    if (items && key === 'length') continue;
    if (items && !(inside(+key, length) && `${+key}` === key)) bad(path, DENSE);
    const entry = look(value, key, path);
    if (entry?.enumerable !== true || !has(entry, 'value')) bad(path, 'expected enumerable data properties');
    put(out, key, copy(entry.value, `${path}.${key}`, memo));
  }
  call(mapSet, memo, value, out);
  return out;
}

// A pair met before counts as same: one that differs makes the whole compare false.
function same(a, b, seen) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || list(a) !== list(b)) return false;
  const met = call(mapGet, seen ??= construct(Maps, []), a) ?? construct(Maps, []), keys = keysOf(a);
  if (call(mapGet, met, b)) return true;
  call(mapSet, seen, a, met), call(mapSet, met, b, 1);
  if (keys.length !== keysOf(b).length) return false;
  for (let i = 0; i < keys.length; i++) if (!has(b, keys[i]) || !same(a[keys[i]], b[keys[i]], seen)) return false;
  return true;
}

function slice(items, start, end, out = [], at = 0) {
  for (let i = start; i < end; i++) put(out, at + i - start, items[i]);
  return out;
}

function checkAt(record, key, { cols, rows }, path) {
  const at = own(record, key);
  if (!isRec(at)) bad(`${path}.${key}`, 'expected a cell coordinate');
  if (!inside(own(at, 'row'), rows) || !inside(own(at, 'col'), cols))
    far(`${path}.${key}: coordinate is outside the viewport`);
}

function checkMeta(meta, viewport, path) {
  const selection = own(meta, 'selection'), surface = own(meta, 'surface');
  if (own(meta, 'focus') != null) checkAt(meta, 'focus', viewport, path);
  if (selection != null) {
    if (!isRec(selection)) bad(`${path}.selection`, 'expected anchor and focus coordinates');
    checkAt(selection, 'anchor', viewport, `${path}.selection`);
    checkAt(selection, 'focus', viewport, `${path}.selection`);
  }
  if (surface !== undefined && !isTier1Surface(surface)) bad(`${path}.surface`, 'expected a Tier-1 surface ID');
}

function isLine(line, cols) {
  if (!list(line) || line.length !== cols) return false;
  for (let i = 0; i < cols; i++) if (!isCell(line[i])) return false;
  return true;
}

function read(input, path) {
  const data = copy(input, path, construct(Maps, []));
  if (!isRec(data)) bad(path, `expected a TUI ${path === 'patch' ? path : 'frame'}`);
  const size = isRec(own(data, 'viewport')) ? data.viewport : {}, cols = own(size, 'cols'), rows = own(size, 'rows');
  if (keysOf(size).length !== 2 || !inside(cols, 1 / 0) || !inside(rows, 1 / 0) || !cols || !rows || !safe(cols * rows))
    far(`${path}.viewport: expected positive integer viewport dimensions with a safe cell count`);
  return { data, viewport: { cols, rows } };
}

function readFrame(input, path) {
  const { data: frame, viewport } = read(input, path), cells = own(frame, 'cells');
  if (!list(cells) || cells.length !== viewport.rows)
    bad(`${path}.cells`, 'expected the grid height to match the viewport');
  for (let row = 0; row < cells.length; row++) if (!isLine(cells[row], viewport.cols))
    bad(`${path}.cells[${row}]`, 'expected one cell per column, each a string or a record with a glyph');
  const { viewport: _v, cells: _c, ...metadata } = frame;
  checkMeta(metadata, viewport, path);
  return { viewport, cells, metadata };
}

function readPatch(input) {
  const { data, viewport } = read(input, 'patch'), runs = own(data, 'runs'), metadata = own(data, 'metadata');
  if (!list(runs)) bad('patch.runs', 'expected a list of cell runs');
  for (let i = 0, last = -1, end = 0; i < runs.length; i++) {
    const path = `patch.runs[${i}]`, run = runs[i], cells = run && own(run, 'cells');
    if (!list(cells) || !cells.length || !isLine(cells, cells.length)) bad(path, 'expected a nonempty cell run');
    const row = own(run, 'row'), col = own(run, 'col');
    if (!inside(row, viewport.rows) || !inside(col, viewport.cols) || cells.length > viewport.cols - col)
      far(`${path}: run is outside the viewport`);
    if (row < last || (row === last && col <= end))
      bad(path, 'runs must be in row order with at least one untouched cell between runs on a row');
    last = row;
    end = col + cells.length;
  }
  if (metadata !== undefined) {
    if (!isRec(metadata) || has(metadata, 'viewport') || has(metadata, 'cells'))
      bad('patch.metadata', 'expected frame metadata');
    checkMeta(metadata, viewport, 'patch.metadata');
  }
  return { viewport, runs, metadata };
}

/** Changed cells as maximal row-major runs. @param {TuiFrame} prevFrame @param {TuiFrame} nextFrame
 * @returns {TuiPatch} */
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

/** A patch's metadata replaces all. @param {TuiFrame} prevFrame @param {TuiPatch} patch */
export function applyTuiPatch(prevFrame, patch) {
  const prev = readFrame(prevFrame, 'prevFrame'), { viewport, runs, metadata } = readPatch(patch), rows = [];
  match(prev.viewport, viewport);
  for (let row = 0; row < viewport.rows; row++) put(rows, row, slice(prev.cells[row], 0, viewport.cols));
  for (let i = 0; i < runs.length; i++) slice(runs[i].cells, 0, runs[i].cells.length, rows[runs[i].row], runs[i].col);
  return { ...(metadata ?? prev.metadata), viewport, cells: rows };
}

/** @param {TuiPatch} patch */
export function summarizeTuiDiff(patch) {
  const { viewport, runs, metadata } = readPatch(patch), metadataChanged = metadata !== undefined;
  let changedCells = 0, changedRows = 0;
  for (let i = 0; i < runs.length; i++) {
    changedCells += runs[i].cells.length;
    if (!i || runs[i].row !== runs[i - 1].row) changedRows++;
  }
  return { totalCells: viewport.cols * viewport.rows, changedCells, changedRows, runCount: runs.length,
    metadataChanged, empty: runs.length === 0 && !metadataChanged };
}
