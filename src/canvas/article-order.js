// A saved grid can describe a resize or crop. Decide by drawn order and composition, never the pin note.
import { oneColumn } from '../model/article.js';
import { canvasRows, wideFlow } from './frames.js';

/** @import { Section, Area } from '../model/types.js' */
/** @typedef {[string, Area]} Slot */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

/** In a single column ordered by top row, each overlapping group has one layer unless the author
 * composed an overlay. A resize alone can extend a picture into the following row.
 * @param {import('../model/types.js').Place[]} rows */
function layered(rows) {
  let edge = 1, layer = 0;
  for (const { area, z = 0 } of rows) {
    if (area[0] < edge && z !== layer) return true;
    edge = Math.max(edge, area[2]);
    layer = z;
  }
  return false;
}

/** Same fallback boxes and row/column ordering as drawnBlocks. A tie keeps document order.
 * @param {Section} section */
function compactStack(section) {
  const compact = section.layout.frames.compact;
  if (!compact?.places) return null;
  const { rows } = canvasRows(section, 'compact', compact.cols);
  /** @type {Slot[]} */
  const slots = section.blocks.map(({ id }, i) => [id, rows[i].area]);
  slots.sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1]);
  const different = slots.some(([id], i) => id !== section.blocks[i].id);
  return { slots, different, follows: !different && oneColumn(rows) && !layered(rows) };
}

/** Only an article with ordered Wide slots can offer Follow or change keyboard order.
 * @param {Section} section */
export function compactOrder(section) {
  return wideFlow(section) ? compactStack(section) : null;
}

/** The reference may move while a separate Compact composition stays in place.
 * @param {Section} section */
export function articleFlow(section, frameName = 'wide', moving = '') {
  return wideFlow(section, moving) &&
    (frameName === 'wide' || (frameName === 'compact' && compactStack(section)?.follows !== false));
}

/** Reuse each slot's leading gap and each block's own height and columns within the supplied range.
 * Only explicit Follow supplies the whole of a separate composition. Keep focal points and layers.
 * @param {Section} section @param {string} frame @param {Slot[]} slots @param {string[]} order
 * @returns {PlaceOp[]} */
function stack(section, frame, slots, order) {
  const areas = new Map(slots);
  const places = section.layout.frames[frame].places;
  /** @type {PlaceOp[]} */ const ops = [];
  // Trailing unplaced blocks already draw after the last saved row, in the new document order.
  let last = order.length - 1;
  while (last >= 0 && !Object.hasOwn(places, order[last])) last--;
  if (last < 0) return ops;
  let row = slots[0][1][0], edge = row;
  for (let i = 0; i <= last; i++) {
    const id = order[i];
    const [start, , end] = slots[i][1];
    row += Math.max(0, start - edge);
    edge = Math.max(edge, end);
    const [top, left, bottom, right] = areas.get(id);
    const next = row + bottom - top;
    if (row !== top || !Object.hasOwn(places, id))
      ops.push({ op: 'place', frame, id, area: [row, left, next, right] });
    row = next;
  }
  return ops;
}

/** Only the explicit button may restack a different Compact composition. The document stays put.
 * @param {Section} section */
export function followArticle(section) {
  const compact = compactOrder(section);
  return compact?.different ? stack(section, 'compact', compact.slots, section.blocks.map(b => b.id)) : [];
}

/** A move owns only the crossed slots. An overlap before or after them must not shift the other rows.
 * @param {Section} section @param {string[]} order @param {number} from @param {number} to */
export function articlePlaces(section, order, from, to) {
  const first = Math.min(from, to), end = Math.max(from, to) + 1;
  const moved = order.slice(first, end);
  const { places } = section.layout.frames.wide;
  const wide = section.blocks.slice(first, end);
  const ops = stack(section, 'wide', wide.map(({ id }) => [id, places[id].area]), moved);
  const compact = compactStack(section);
  if (compact?.follows) ops.push(...stack(section, 'compact', compact.slots.slice(first, end), moved));
  return ops;
}
