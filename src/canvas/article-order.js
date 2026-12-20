// A saved grid can describe a resize or crop. Decide by drawn order and composition, never the pin note.
import { oneColumn } from '../model/article.js';
import { canvasRows, wideFlow } from './frames.js';

/** @import { Section, Area } from '../model/types.js' */
/** @typedef {[string, Area]} Slot */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

/** Same fallback boxes and row/column ordering as drawnBlocks. A tie keeps document order.
 * Unlike a side-by-side composition, overlapping heights alone do not break a stack.
 * @param {Section} section */
function compactStack(section) {
  const compact = section.layout.frames.compact;
  if (!compact?.places) return null;
  const { rows } = canvasRows(section, 'compact', compact.cols);
  /** @type {Slot[]} */
  const slots = section.blocks.map(({ id }, i) => [id, rows[i].area]);
  slots.sort(([, a], [, b]) => a[0] - b[0] || a[1] - b[1]);
  const different = slots.some(([id], i) => id !== section.blocks[i].id);
  return { slots, different, follows: !different && oneColumn(rows) };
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

/** Re-use each slot's leading gap and each block's own height and columns. A place op that only
 * changes area leaves its focal point and layer intact. On explicit Follow, unpack overlapping rows.
 * @param {Section} section @param {string} frame @param {Slot[]} slots @param {string[]} order
 * @returns {PlaceOp[]} */
function stack(section, frame, slots, order) {
  const areas = new Map(slots);
  const places = section.layout.frames[frame].places;
  /** @type {PlaceOp[]} */ const ops = [];
  // Trailing unplaced blocks already draw after the last saved row, in the new document order.
  let last = order.length - 1;
  while (last >= 0 && !Object.hasOwn(places, order[last])) last--;
  let edge = 1, row = 1;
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

/** @param {Section} section @param {string[]} order */
export function articlePlaces(section, order) {
  const { places } = section.layout.frames.wide;
  const ops = stack(section, 'wide', section.blocks.map(({ id }) => [id, places[id].area]), order);
  const compact = compactStack(section);
  if (compact?.follows) ops.push(...stack(section, 'compact', compact.slots, order));
  return ops;
}
