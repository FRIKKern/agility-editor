// How import-fe.js places blocks on its pinned grids, on items it has already read as own data: boxes are fitted by
// indexed loops over lists of our own, and every entry is defined, never assigned or pushed, so no Array, Object or
// Math member a page could replace, and no prototype setter, decides a row. Each scan step is charged to the call.
import { COLS, gridLine, overlaps } from './import-fe-audit.js';
import { append, own, put, refuse } from './import-fe-own.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {{ block: Block, wide: Place, compact?: Place }} Item */
/** @typedef {{ id: string, place: Place }} Placement */
/** @typedef {(count: number) => void} Charge */

/** @param {string} path @param {string} message @returns {never} */
export function fail(path, message) {
  throw refuse(path, message);
}

/** @param {Item} a @param {Item} b */
export const byWidePosition = (a, b) => a.wide.area[0] - b.wide.area[0] || a.wide.area[1] - b.wide.area[1];

/** @param {number} top @param {number} height @param {string} id */
function endRow(top, height, id) {
  const bottom = top + height;
  if (!gridLine(bottom)) fail(id, 'placement exceeds the safe row range');
  return bottom;
}

/** Give earlier entries priority. Scanning occupied boxes by top row finds the first available fit below a collision.
 * @param {Placement[]} entries @param {Charge} charge @returns {Record<string, Place>} */
export function fitPlaces(entries, charge) {
  /** @type {number[][]} */ const occupied = [];
  for (let e = 0; e < entries.length; e++) {
    const { id, place } = entries[e], area = place.area, height = area[2] - area[0];
    for (let j = 0; j < occupied.length; j++) {
      charge(1);
      const prior = occupied[j];
      if (prior[0] >= area[2]) break;
      if (!overlaps(area, prior)) continue;
      put(area, 0, prior[2]);
      put(area, 2, endRow(area[0], height, id));
    }
    let at = occupied.length;
    for (let j = 0; at === occupied.length && j < occupied.length; j++) if (occupied[j][0] > area[0]) at = j;
    charge(occupied.length);
    for (let j = occupied.length; j > at; j--) put(occupied, j, occupied[j - 1]);
    put(occupied, at, area);
  }
  /** @type {Record<string, Place>} */ const places = {};
  for (let e = 0; e < entries.length; e++) put(places, entries[e].id, entries[e].place);
  return places;
}

/** @param {Item[]} items @param {Charge} charge */
export function compactPlaces(items, charge) {
  /** @type {Placement[]} */ const entries = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].compact) append(entries, { __proto__: null, id: items[i].block.id, place: items[i].compact });
  }
  const places = fitPlaces(entries, charge);
  let row = 1;
  for (let i = 0; i < entries.length; i++) if (entries[i].place.area[2] > row) row = entries[i].place.area[2];
  for (let i = 0; i < items.length; i++) {
    const { block, wide, compact } = items[i];
    if (compact) continue;
    const end = endRow(row, wide.area[2] - wide.area[0], block.id);
    /** @type {Place} */ const place = { area: [row, 1, end, COLS.compact + 1] };
    const focal = /** @type {Place['focal'] | undefined} */ (own(wide, 'focal'));
    if (focal) put(place, 'focal', [focal[0], focal[1]]);
    put(places, block.id, place);
    row = end;
  }
  return places;
}
