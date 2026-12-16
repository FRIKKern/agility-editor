// The compact suggestion from the wide frame (seam 1 rule 3): a new compact frame starts pinned from it. This is the
// M0 baseline, a full-width stack in wide reading order; a smarter deriver must beat it before it replaces it.
// Areas are [rowStart, colStart, rowEnd, colEnd] on grid lines, 1-based, ends exclusive.
import { clampFocal, isFocal } from './focal.js';

/** @typedef {[number, number, number, number]} Area */
/** @typedef {{ area: Area, z?: number, focal?: [number, number] }} Place */
/** @typedef {{ cols: number, places?: Record<string, Place> }} Frame */
/** @typedef {{ blocks?: { id: string }[] }} Section */

/**
 * The wide places in reading order: bands of places whose rows overlap (a chain of overlaps is one band), bands top
 * to bottom, each band left to right. Ties keep block order.
 * @param {[string, Area][]} placed in block order
 * @returns {[string, Area][]}
 */
export function readingOrder(placed) {
  const byRow = placed.map((p, k) => ({ p, k })).sort((a, b) => a.p[1][0] - b.p[1][0] || a.k - b.k);
  /** @type {{ p: [string, Area], k: number }[][]} */
  const bands = [];
  let end = -Infinity;
  for (const x of byRow) {
    if (x.p[1][0] < end) bands[bands.length - 1].push(x);
    else bands.push([x]);
    end = Math.max(end, x.p[1][2]);
  }
  return bands.flatMap((band) => band.sort((a, b) => a.p[1][1] - b.p[1][1] || a.k - b.k).map((x) => x.p));
}

/**
 * Places for a new compact frame: every block full width (columns 1 to cols + 1), stacked downwards in wide reading
 * order, each keeping its wide height in rows (at least 1) and its wide focal point, so a derived frame crops a picture
 * around the same point (rule 5 keeps it per frame once pinned). A malformed point crops nothing in wide, so it is not
 * copied (isFocal). A child with no wide place follows in block order, one row high (rule 4). A wide place for an id
 * that is not a child is kept, so Validate still finds it.
 * @param {Section} section
 * @param {Frame} wideFrame
 * @param {number} [cols]
 * @returns {Record<string, Place>}
 */
export function suggestCompact(section, wideFrame, cols = 8) {
  const wide = wideFrame?.places ?? {};
  const ids = (section?.blocks ?? []).map((b) => b.id);
  for (const id of Object.keys(wide)) if (!ids.includes(id)) ids.push(id);
  const placed = ids.filter((id) => wide[id]).map((id) => /** @type {[string, Area]} */ ([id, wide[id].area]));
  /** @type {{ id: string, h: number, focal: Place['focal'] }[]} */
  const order = [
    ...readingOrder(placed).map(([id, a]) => ({ id, h: a[2] - a[0], focal: wide[id].focal })),
    ...ids.filter((id) => !wide[id]).map((id) => ({ id, h: 1, focal: undefined })),
  ];
  /** @type {Record<string, Place>} */
  const out = {};
  let row = 1;
  for (const { id, h, focal } of order) {
    const n = Math.max(1, h || 0);
    out[id] = { area: [row, 1, row + n, cols + 1], ...(isFocal(focal) && { focal: clampFocal(focal) }) };
    row += n;
  }
  return out;
}
