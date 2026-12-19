// The compact suggestion from the wide frame (seam 1 rule 3): a new compact frame starts pinned from it. This is the
// M0 baseline, a full-width stack in wide reading order; a smarter deriver must beat it before it replaces it.
// Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive.
// Sections, frames, places, areas and focal points are read as own data by one reader per call (derive-read.js):
// each object's keys and descriptors once, nothing inherited, no accessor or get trap run, a function never read, and
// a hostile proxy reads as no data. Every visit, own key, comparison and output item is charged to the call's budget;
// a call past it gives no suggestion and no order, and never throws. No page-replaceable built-in runs.
import { apply, deriveReader, put } from './derive-read.js';

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ area: Area, z?: number, focal?: [number, number] }} Place */
/** @typedef {{ cols: number, places?: Record<string, Place> }} Frame */
/** @typedef {{ blocks?: { id: string }[] }} Section */
/** @typedef {{ p: unknown, k: number, top: number, left: number, bottom: number }} Entry */
/** @typedef {ReturnType<typeof deriveReader>} Reader */

// Built-ins taken once, at load, so a page that later replaces one (Set.prototype.has, Number.isFinite, Object.keys,
// Reflect.apply, ...) cannot make every id look seen, every line look unfinite or a key run a setter.
const NativeSet = Set, setHas = Set.prototype.has, setAdd = Set.prototype.add;
const create = Object.create, keysOf = Object.keys;
const finite = Number.isFinite, isSafeInteger = Number.isSafeInteger, MAX_SAFE = Number.MAX_SAFE_INTEGER;

/** Sorts entries by `key`, ties by first position, as a fresh list: a merge sort with no Array.prototype.sort, every
 * comparison and move charged. @param {Reader} r @param {Entry[]} list @param {'top' | 'left'} key */
function sortBy(r, list, key) {
  let from = list;
  for (let width = 1; width < from.length; width *= 2) {
    /** @type {Entry[]} */ const to = [];
    for (let lo = 0; lo < from.length; lo += 2 * width) {
      const mid = lo + width < from.length ? lo + width : from.length;
      const hi = lo + 2 * width < from.length ? lo + 2 * width : from.length;
      let i = lo, j = mid;
      while (i < mid || j < hi) {
        r.charge(1);
        // Each side is read only while it holds an entry, so no index past the end reaches a prototype.
        let right = i >= mid;
        if (!right && j < hi) {
          const x = from[i], y = from[j];
          right = y[key] < x[key] || (y[key] === x[key] && y.k < x.k);
        }
        put(to, to.length, right ? from[j++] : from[i++]);
      }
    }
    from = to;
  }
  return from;
}

/** Entries in reading order: bands of entries whose rows overlap (a chain of overlaps is one band), bands top to
 * bottom, each band left to right. @param {Reader} r @param {Entry[]} entries @returns {Entry[]} */
function ordered(r, entries) {
  const byRow = sortBy(r, entries, 'top');
  /** @type {Entry[][]} */ const bands = [];
  let end = -Infinity;
  for (let i = 0; i < byRow.length; i += 1) {
    const x = byRow[i];
    if (x.top < end) put(bands[bands.length - 1], bands[bands.length - 1].length, x);
    else put(bands, bands.length, [x]);
    if (x.bottom > end) end = x.bottom;
  }
  /** @type {Entry[]} */ const out = [];
  for (let b = 0; b < bands.length; b += 1) {
    const band = sortBy(r, bands[b], 'left');
    for (let i = 0; i < band.length; i += 1) put(out, out.length, band[i]);
  }
  return out;
}

/** A list's own items when it has no hole, accessor or trap below its length and at least `n` of them, else null.
 * @param {Reader} r @param {unknown} value @param {number} n @param {number} depth */
function dense(r, value, n, depth) {
  const read = r.list(value, depth);
  return read.length >= n && read.items.length === read.length ? read.items : null;
}

/**
 * The wide places in reading order: bands of places whose rows overlap (a chain of overlaps is one band), bands top
 * to bottom, each band left to right. Ties keep block order. An item that is no whole [id, area] list, or whose area
 * has no own finite top, left and bottom line, is left out; each one kept is returned as given.
 * @template {[string, Area]} T
 * @param {T[]} placed in block order
 * @returns {T[]}
 */
export function readingOrder(placed) {
  const r = deriveReader();
  try {
    const items = r.list(placed, 0).items;
    /** @type {Entry[]} */ const byRow = [];
    for (let k = 0; k < items.length; k += 1) {
      const pair = dense(r, items[k], 2, 1);
      const area = pair ? dense(r, pair[1], 3, 2) : null;
      if (!area) continue;
      const top = r.visit(area[0], 3), left = r.visit(area[1], 3), bottom = r.visit(area[2], 3);
      if (!finite(top) || !finite(left) || !finite(bottom)) continue;
      put(byRow, byRow.length, /** @type {Entry} */ ({ __proto__: null, p: items[k], k, top, left, bottom }));
    }
    const order = ordered(r, byRow);
    /** @type {T[]} */ const out = [];
    for (let i = 0; i < order.length; i += 1) {
      r.charge(1);
      put(out, i, order[i].p);
    }
    return out;
  } catch (error) {
    if (error === r.stop) return [];
    throw error;
  }
}

/** An area of four own whole-number lines, as a fresh array, or null. @param {Reader} r @param {unknown} value */
function wholeArea(r, value) {
  const read = r.list(value, 3);
  if (read.length !== 4 || read.items.length !== 4) return null;
  /** @type {number[]} */ const area = [];
  for (let i = 0; i < 4; i += 1) {
    const line = r.visit(read.items[i], 4);
    if (!isSafeInteger(line)) return null;
    put(area, i, line);
  }
  return /** @type {Area} */ (area);
}

/** A clamped copy of a focal point of two own finite numbers, or undefined. @param {Reader} r @param {unknown} value */
function focalOf(r, value) {
  const read = r.list(value, 3);
  if (read.length !== 2 || read.items.length !== 2) return undefined;
  const x = r.visit(read.items[0], 4), y = r.visit(read.items[1], 4);
  if (!finite(x) || !finite(y)) return undefined;
  const clamp = (/** @type {number} */ v) => (v > 0 ? (v < 1 ? v : 1) : 0);
  return /** @type {[number, number]} */ ([clamp(/** @type {number} */ (x)), clamp(/** @type {number} */ (y))]);
}

/**
 * Places for a new compact frame: every block full width (columns 1 to cols + 1), stacked downwards in wide reading
 * order, each keeping its wide height in rows (at least 1) and its wide focal point, so a derived frame crops a picture
 * around the same point (rule 5 keeps it per frame once pinned). A malformed point crops nothing in wide, so it is not
 * copied. A child with no wide place follows in block order, one row high (rule 4); so does one whose area is not
 * four whole-number lines. A wide place for an id that is not a child is kept, so Validate still finds it. An id is
 * placed once. A height that would carry a row past the largest safe integer keeps one row, and cols that is no whole
 * number from 1 is 8. A call past its read budget suggests nothing.
 * @param {Section} section
 * @param {Frame} wideFrame
 * @param {number} [cols]
 * @returns {Record<string, Place>}
 */
export function suggestCompact(section, wideFrame, cols = 8) {
  const r = deriveReader();
  try {
    return suggest(r, section, wideFrame, isSafeInteger(cols) && cols >= 1 && isSafeInteger(cols + 1) ? cols : 8);
  } catch (error) {
    if (error === r.stop) return {};
    throw error;
  }
}

/** @param {Reader} r @param {unknown} section @param {unknown} wideFrame @param {number} width */
function suggest(r, section, wideFrame, width) {
  const wide = r.record(r.record(wideFrame, 0).places, 1);
  const blocks = r.list(r.record(section, 0).blocks, 1).items;
  const wideIds = apply(keysOf, undefined, [wide]);
  r.charge(blocks.length + wideIds.length);
  /** @type {unknown[]} */ const ids = [];
  for (let i = 0; i < blocks.length; i += 1) put(ids, ids.length, r.visit(r.record(blocks[i], 2).id, 3));
  for (let i = 0; i < wideIds.length; i += 1) put(ids, ids.length, wideIds[i]);
  /** @type {Set<string>} */ const seen = new NativeSet();
  /** @type {Entry[]} */ const placed = [];
  /** @type {string[]} */ const loose = [];
  /** @type {Record<string, Place['focal']>} */ const focals = create(null);
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (typeof id !== 'string' || apply(setHas, seen, [id])) continue;
    apply(setAdd, seen, [id]);
    const place = r.record(wide[id], 2);
    const area = wholeArea(r, place.area);
    if (area) {
      put(placed, placed.length, /** @type {Entry} */ ({ __proto__: null, p: [id, area], k: placed.length,
        top: area[0], left: area[1], bottom: area[2] }));
      put(focals, id, focalOf(r, place.focal));
    } else put(loose, loose.length, id);
  }
  const order = ordered(r, placed);
  /** @type {Record<string, Place>} */ const out = {};
  const count = order.length + loose.length;
  let row = 1;
  for (let i = 0; i < count; i += 1) {
    r.charge(1);
    const wideOne = i < order.length;
    const pair = wideOne ? /** @type {[string, Area]} */ (order[i].p) : null;
    const id = pair ? pair[0] : loose[i - order.length];
    const h = pair ? pair[1][2] - pair[1][0] : 1;
    // Each later block needs at least one row, so a height counts only if those rows stay safe integers too.
    const n = isSafeInteger(h) && h > 1 && row + h + (count - 1 - i) <= MAX_SAFE ? h : 1;
    const focal = pair ? focals[id] : undefined;
    const area = [row, 1, row + n, width + 1];
    put(out, id, focal ? { area, focal } : { area });
    row += n;
  }
  return out;
}
