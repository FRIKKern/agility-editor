// Saved boxes describe sizes and crops as well as position. Only a stack already in document
// order can safely follow a move. Neither the presence of a pin nor its free-text reason decides.
import { readingOrder } from '../geometry/derive.js';
import { articleColumn } from '../model/article.js';
import { canvasRows } from './frames.js';

/** @import { Section, Area } from '../model/types.js' */
/** @typedef {[string, Area]} Slot */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

/** Read the same fallback rows as the canvas for missing placements. Derived frames need no writes.
 * @param {Section} section */
export function compactOrder(section) {
  const compact = section.layout?.frames?.compact;
  if (!compact?.places || !articleColumn(section)) return null;
  const { rows } = canvasRows(section, 'compact', compact.cols);
  /** @type {Slot[]} */
  const source = section.blocks.map(({ id }, i) => [id, rows[i].area]);
  const slots = readingOrder(source);
  if (slots.length !== source.length) return { slots, different: false, follows: false };
  const different = slots.some(([id], i) => id !== source[i][0]);
  const follows = !different &&
    slots.every(([, area], i) => !i || area[0] >= slots[i - 1][1][2]);
  return { slots, different, follows };
}

/** Re-use each slot's leading gap and each block's own height and columns. A place op that only
 * changes area leaves its focal point and layer intact. On explicit Follow, unpack overlapping rows.
 * @param {Section} section @param {string} frame @param {Slot[]} slots @param {string[]} order
 * @returns {PlaceOp[]} */
function stack(section, frame, slots, order) {
  const areas = new Map(slots);
  const places = section.layout.frames[frame].places;
  /** @type {PlaceOp[]} */ const ops = [];
  let edge = 1, row = 1;
  for (const [i, id] of order.entries()) {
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

/** @param {Section} section @param {string[]} order */
export function articlePlaces(section, order) {
  const { places } = section.layout.frames.wide;
  const ops = stack(section, 'wide', section.blocks.map(({ id }) => [id, places[id].area]), order);
  const compact = compactOrder(section);
  if (compact?.follows) ops.push(...stack(section, 'compact', compact.slots, order));
  return ops;
}
