// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e app/src/resize-ratio.js
// Shift held on a corner handle keeps a lone block's shape (ours, not read on the oracle): the columns come from the
// pointer as on any pull, and the rows are the nearest whose drawn height keeps the width-to-height ratio the block
// had at the press. A side handle, or a pull with Shift let go, is a free pull.
// Events, boxes, snapshots, areas and track lists are read as own data, each (object, key) once per call even when
// objects are shared: no getter, iterator or prototype supplies a value, a value of the wrong type is no value before
// any arithmetic runs, and a throwing proxy reads as none. Built-ins are taken at load, so a page that replaces them
// later changes nothing.

const { getOwnPropertyDescriptor: describe, hasOwn } = Object;
const { isFinite, isSafeInteger } = Number, { max: most, round } = Math, isArray = Array.isArray;
const apply = Reflect.apply, SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;
const includes = String.prototype.includes;

/** @typedef {import('../../geometry/snapshot.js').Snapshot} Snapshot */
/** @typedef {[number, number, number, number]} Area [r0, c0, r1, c1], exclusive ends */
/** @typedef {(value: unknown, key: PropertyKey, enumerable?: boolean) => any} Read */

/** Own data at `key` of an object, else undefined. @param {unknown} value @param {PropertyKey} key @returns {any} */
function own(value, key, enumerable = true) {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && (!enumerable || entry.enumerable === true)
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A reader for one call: each (object, key) is described once, 0 and '0' alike, so a shared object answers the
 * same each time. @returns {Read} */
function reader() {
  const seen = new SavedMap();
  return (value, key, enumerable = true) => {
    const k = typeof key === 'number' ? '' + key : key;
    let keys = apply(mapGet, seen, [value]);
    if (keys === undefined) apply(mapSet, seen, [value, (keys = new SavedMap())]);
    if (!apply(mapHas, keys, [k])) apply(mapSet, keys, [k, own(value, k, enumerable)]);
    return apply(mapGet, keys, [k]);
  };
}

/** A finite number, else NaN. @param {unknown} v @returns {number} */
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : NaN);

/** Item `i` of a list as a finite number; NaN off its own length or for no list. @param {unknown} list
 * @param {number} i @param {Read} read */
function item(list, i, read) {
  let length = -1;
  try {
    if (isArray(list)) length = read(list, 'length', false);
  } catch {
    return NaN;
  }
  return isSafeInteger(i) && i >= 0 && isSafeInteger(length) && i < length ? num(read(list, i)) : NaN;
}

// A corner pull with Shift held keeps the shape.
/** @type {(e: { shiftKey?: boolean }, dir: string) => boolean} */
export const keepsShape = (e, dir) => own(e, 'shiftKey') === true
  && (dir === 'se' || dir === 'sw' || dir === 'ne' || dir === 'nw');

// The block's ratio from its drawn box at the press; 0 when there is none.
/** @type {(rect: { width: number, height: number }) => number} */
export const ratioOf = (rect) => {
  const width = num(own(rect, 'width')), height = num(own(rect, 'height'));
  const ratio = height > 0 ? width / height : 0;
  return isFinite(ratio) ? ratio : 0;
};

// The area with its rows set from its columns: n rows draw n pitches less one gap. A north corner moves the start row,
// stopping at the grid's top; the others move the end row. Rows the content needs are added after, as on any pull.
// A ratio that is no finite number above 0, or a snapshot, area or handle that cannot be read, leaves the area's
// own lines as they are (NaN for a line that is no safe integer).
/** @param {Snapshot} m @param {number} ratio @param {Area} area @param {string} dir @returns {Area} */
export function shapeRows(m, ratio, area, dir) {
  const read = reader();
  const line = (/** @type {number} */ i) => {
    const v = isArray(area) && read(area, 'length', false) === 4 ? read(area, i) : undefined;
    return isSafeInteger(v) ? v : NaN;
  };
  let r0 = NaN, c0 = NaN, r1 = NaN, c1 = NaN;
  try {
    r0 = line(0), c0 = line(1), r1 = line(2), c1 = line(3);
  } catch {
    r0 = c0 = r1 = c1 = NaN;
  }
  if (typeof ratio !== 'number' || !isFinite(ratio) || !(ratio > 0) || typeof dir !== 'string'
    || !isSafeInteger(r0) || !isSafeInteger(c0) || !isSafeInteger(r1) || !isSafeInteger(c1)) return [r0, c0, r1, c1];
  const width = item(read(m, 'colEnd'), c1 - 2, read) - item(read(m, 'colStart'), c0 - 1, read);
  const rg = num(read(m, 'rg')), pitch = num(read(m, 'pitch'));
  const rows = pitch > 0 ? most(1, round((width / ratio + rg) / pitch)) : NaN;
  if (!isSafeInteger(rows)) return [r0, c0, r1, c1];
  const north = apply(includes, dir, ['n']);
  const start = north ? most(1, r1 - rows) : r0, end = north ? r1 : r0 + rows;
  return isSafeInteger(start) && isSafeInteger(end) ? [start, c0, end, c1] : [r0, c0, r1, c1];
}
