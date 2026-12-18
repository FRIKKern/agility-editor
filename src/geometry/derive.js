// The compact suggestion from the wide frame (seam 1 rule 3): a new compact frame starts pinned from it. This is the
// M0 baseline, a full-width stack in wide reading order; a smarter deriver must beat it before it replaces it.
// Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive.
// Sections, frames, places, areas and focal points are read once each, as own data: no prototype supplies a key, an
// accessor or a trap supplies nothing, a hostile proxy reads as no data, and no page-replaceable prototype member
// runs. Loops are indexed, over fresh arrays.
import { clampFocal, isFocal } from './focal.js';
import { ownList, ownRecord } from '../model/own-data.js';

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ area: Area, z?: number, focal?: [number, number] }} Place */
/** @typedef {{ cols: number, places?: Record<string, Place> }} Frame */
/** @typedef {{ blocks?: { id: string }[] }} Section */
/** @typedef {{ p: unknown, k: number, top: number, left: number, bottom: number }} Entry */

// Built-ins taken once, at load, so a page that later replaces one (Set.prototype.has, Number.isFinite, Object.keys,
// Reflect.apply, ...) cannot make every id look seen, every line look unfinite or a key run a setter.
const NativeSet = Set;
const setHas = Set.prototype.has;
const setAdd = Set.prototype.add;
const apply = Reflect.apply;
const create = Object.create;
const defineProperty = Object.defineProperty;
const keysOf = Object.keys;
const finite = Number.isFinite;
const isSafeInteger = Number.isSafeInteger;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

/** Defines `value` at `key` as plain data: no setter runs, and a key named __proto__ stays a key.
 * @param {object} target @param {string | number} key @param {unknown} value */
function put(target, key, value) {
  /** @type {PropertyDescriptor} */ const entry = create(null);
  entry.value = value;
  entry.enumerable = true;
  entry.writable = true;
  entry.configurable = true;
  defineProperty(target, key, entry);
}

/** Sorts entries in place by `key`, ties by first position, with no Array.prototype.sort.
 * @param {Entry[]} list @param {'top' | 'left'} key */
function sortBy(list, key) {
  for (let i = 1; i < list.length; i += 1) {
    const x = list[i];
    let j = i;
    while (j > 0 && (list[j - 1][key] - x[key] || list[j - 1].k - x.k) > 0) {
      put(list, j, list[j - 1]);
      j -= 1;
    }
    put(list, j, x);
  }
}

/** A list's own items when it has no hole, accessor or trap below its length and at least `n` of them, else
 * null: no item is shifted into another's place, and no index past the end reaches Array.prototype.
 * @param {unknown} value @param {number} n */
function dense(value, n) {
  const read = ownList(value);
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
  const items = ownList(placed).items;
  /** @type {Entry[]} */ const byRow = [];
  for (let k = 0; k < items.length; k += 1) {
    const pair = dense(items[k], 2);
    const area = pair ? dense(pair[1], 3) : null;
    if (!area) continue;
    const top = area[0], left = area[1], bottom = area[2];
    if (!finite(top) || !finite(left) || !finite(bottom)) continue;
    put(byRow, byRow.length, { p: items[k], k, top, left, bottom });
  }
  sortBy(byRow, 'top');
  /** @type {Entry[][]} */ const bands = [];
  let end = -Infinity;
  for (let i = 0; i < byRow.length; i += 1) {
    const x = byRow[i];
    if (x.top < end) put(bands[bands.length - 1], bands[bands.length - 1].length, x);
    else put(bands, bands.length, [x]);
    if (x.bottom > end) end = x.bottom;
  }
  /** @type {T[]} */ const out = [];
  for (let b = 0; b < bands.length; b += 1) {
    sortBy(bands[b], 'left');
    for (let i = 0; i < bands[b].length; i += 1) put(out, out.length, bands[b][i].p);
  }
  return out;
}

/** An area of four own whole-number lines, as a fresh array, or null. @param {unknown} value */
function wholeArea(value) {
  const read = ownList(value);
  if (read.length !== 4 || read.items.length !== 4) return null;
  const area = [read.items[0], read.items[1], read.items[2], read.items[3]];
  for (let i = 0; i < 4; i += 1) if (!isSafeInteger(area[i])) return null;
  return /** @type {Area} */ (area);
}

/** A clamped copy of a focal point of two own finite numbers, or undefined. @param {unknown} value */
function focalOf(value) {
  const read = ownList(value);
  if (read.length !== 2 || read.items.length !== 2) return undefined;
  const point = [read.items[0], read.items[1]];
  return isFocal(point) ? clampFocal(point) : undefined;
}

/**
 * Places for a new compact frame: every block full width (columns 1 to cols + 1), stacked downwards in wide reading
 * order, each keeping its wide height in rows (at least 1) and its wide focal point, so a derived frame crops a picture
 * around the same point (rule 5 keeps it per frame once pinned). A malformed point crops nothing in wide, so it is not
 * copied (isFocal). A child with no wide place follows in block order, one row high (rule 4); so does one whose area
 * is not four whole-number lines. A wide place for an id that is not a child is kept, so Validate still finds it. An
 * id is placed once. A height that would carry a row past the largest safe integer keeps one row, and cols that is
 * no whole number from 1 is 8.
 * @param {Section} section
 * @param {Frame} wideFrame
 * @param {number} [cols]
 * @returns {Record<string, Place>}
 */
export function suggestCompact(section, wideFrame, cols = 8) {
  const width = isSafeInteger(cols) && cols >= 1 && isSafeInteger(cols + 1) ? cols : 8;
  const wide = ownRecord(ownRecord(wideFrame).places);
  const blocks = ownList(ownRecord(section).blocks).items;
  const wideIds = keysOf(wide);
  /** @type {unknown[]} */ const ids = [];
  for (let i = 0; i < blocks.length; i += 1) put(ids, ids.length, ownRecord(blocks[i]).id);
  for (let i = 0; i < wideIds.length; i += 1) put(ids, ids.length, wideIds[i]);
  /** @type {Set<string>} */ const seen = new NativeSet();
  /** @type {[string, Area][]} */ const placed = [];
  /** @type {string[]} */ const loose = [];
  /** @type {Record<string, Place['focal']>} */ const focals = create(null);
  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    if (typeof id !== 'string' || apply(setHas, seen, [id])) continue;
    apply(setAdd, seen, [id]);
    const place = ownRecord(wide[id]);
    const area = wholeArea(place.area);
    if (area) {
      put(placed, placed.length, [id, area]);
      focals[id] = focalOf(place.focal);
    } else put(loose, loose.length, id);
  }
  const order = readingOrder(placed);
  /** @type {Record<string, Place>} */ const out = {};
  const count = order.length + loose.length;
  let row = 1;
  for (let i = 0; i < count; i += 1) {
    const wideOne = i < order.length;
    const id = wideOne ? order[i][0] : loose[i - order.length];
    const h = wideOne ? order[i][1][2] - order[i][1][0] : 1;
    // Each later block needs at least one row, so a height counts only if those rows stay safe integers too.
    const n = isSafeInteger(h) && h > 1 && row + h + (count - 1 - i) <= MAX_SAFE ? h : 1;
    const focal = wideOne ? focals[id] : undefined;
    const area = [row, 1, row + n, width + 1];
    put(out, id, focal ? { area, focal } : { area });
    row += n;
  }
  return out;
}
