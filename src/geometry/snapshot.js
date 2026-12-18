// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/editor.js
// measure() as a pure function: the caller reads the grid (its left edge, track sizes and gaps) and passes the
// numbers; no DOM here. Frames come from the section later; here a snapshot is just numbers.
// The grid and its track lists are read as own data: no getter, trap or prototype supplies a field or a track, each
// field and list length is read once (one list given as both cols and rows is read once), a list with a hole or an
// item that is no finite number of at least 0 has no tracks, and a hostile proxy reads as no grid instead of throwing.
// Edges that overflow to Infinity give no columns, and a row step that is not above 0 and finite is Infinity.

// Taken once at load, so a page that replaces one later cannot change what is read.
const describe = Object.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn;
const define = Object.defineProperty;
const create = Object.create;
const isArray = Array.isArray;
const isFinite = Number.isFinite;
const isSafeInteger = Number.isSafeInteger;

/**
 * @typedef {object} Snapshot
 * @property {number[]} cols column track widths
 * @property {number[]} rows row track heights
 * @property {number} cg column gap
 * @property {number} rg row gap
 * @property {number[]} colStart each column's left edge
 * @property {number[]} colEnd each column's right edge
 * @property {number} rowMin the smallest row height
 * @property {number} pitch one row step: the smallest row plus the row gap
 */

/** Puts `value` at `index` as data, on a descriptor with no prototype: no setter runs and an inherited `get` or `set`
 * cannot make it an accessor. @param {number[]} list @param {number} index @param {number} value */
function put(list, index, value) {
  const entry = create(null);
  entry.value = value;
  entry.writable = true;
  entry.enumerable = true;
  entry.configurable = true;
  define(list, index, entry);
}

/** The own enumerable data value at `key`, read once, or undefined: a getter, a prototype or a throwing trap supplies
 * none. @param {unknown} value @param {PropertyKey} key @param {boolean} [enumerable] */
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

/** A finite number, or 0. @param {unknown} value */
const finite = (value) => typeof value === 'number' && isFinite(value) ? value : 0;

/** A finite number above 0, or 0: a gap is never negative. @param {unknown} value */
const gap = (value) => typeof value === 'number' && isFinite(value) && value > 0 ? value : 0;

/** A fresh copy of a list built here. @param {number[]} list @returns {number[]} */
function copy(list) {
  /** @type {number[]} */ const out = [];
  for (let i = 0; i < list.length; i += 1) put(out, i, list[i]);
  return out;
}

/** A copy of `list` when it is an array whose own length (read once, 0 to 2^32 - 1) is dense with own finite
 * numbers of at least 0; else an empty list, so a hole never shifts the tracks after it.
 * @param {unknown} list @returns {number[]} */
function tracksOf(list) {
  /** @type {number[]} */ const out = [];
  let ok = false;
  try {
    ok = isArray(list);
  } catch {
    return out;
  }
  const length = ok ? own(list, 'length', false) : -1;
  if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > 0xffffffff) return out;
  for (let i = 0; i < length; i += 1) {
    const track = own(list, i);
    if (typeof track !== 'number' || !isFinite(track) || !(track >= 0)) return [];
    put(out, i, track > 0 ? track : 0);
  }
  return out;
}

/**
 * @param {{ left: number, cols: number[], rows: number[], columnGap?: number, rowGap?: number }} grid
 * @returns {Snapshot}
 */
export function snapshot(grid) {
  const left = finite(own(grid, 'left'));
  const cg = gap(own(grid, 'columnGap'));
  const rg = gap(own(grid, 'rowGap'));
  const colList = own(grid, 'cols'), rowList = own(grid, 'rows');
  let cols = tracksOf(colList);
  // The same list as both: read once, so a trap cannot give the columns and the rows different tracks.
  const rows = rowList === colList ? copy(cols) : tracksOf(rowList);
  /** @type {number[]} */ let colStart = [];
  /** @type {number[]} */ let colEnd = [];
  let x = left;
  for (let i = 0; i < cols.length; i += 1) {
    // The gap is added only on the way to a next column: the space after the last one is never an edge.
    const w = cols[i], end = x + w, next = i + 1 < cols.length ? x + (w + cg) : end;
    if (!isFinite(end) || !isFinite(next)) {
      cols = [];
      colStart = [];
      colEnd = [];
      break;
    }
    put(colStart, i, x);
    put(colEnd, i, end);
    x = next;
  }
  let rowMin = Infinity;
  for (let i = 0; i < rows.length; i += 1) if (rows[i] < rowMin) rowMin = rows[i];
  const step = rowMin + rg;
  return { cols, rows, cg, rg, colStart, colEnd, rowMin, pitch: step > 0 && isFinite(step) ? step : Infinity };
}
