import { articleColumn as articleFlow } from './frames.js';
import { canvasBlocks } from './roving.js';

export { articleFlow };

/** @import { Section } from '../model/types.js' */
/** @typedef {import('../ops/place.js').PlaceOp | import('../ops/move-block.js').MoveBlockOp} FlowOp */

/** Take the destination's ordinal position. Keep each block's height, columns, focal point and z,
 * and each slot's preceding gap. Derived frames follow the changed order without becoming pinned.
 * Test the committed layout, then carry any horizontal nudge in the same held chord into the move.
 * @param {Section} section @param {string} id @param {number} to @param {Section} [preview]
 * @param {Section} [origin] the checked column as it was when Alt went down @returns {FlowOp[]} */
export function reorderArticle(section, id, to, preview = section, origin = section) {
  if (!articleFlow(origin)) return [];
  const order = section.blocks.map(block => block.id);
  const from = order.indexOf(id);
  if (from < 0 || to === from || to < 0 || to >= order.length) return [];
  order.splice(from, 1);
  order.splice(to, 0, id);
  /** @type {FlowOp[]} */
  const ops = [{ op: 'move-block', section: section.id, id, to }];
  // Only the reference receives place ops. A saved mobile composition owns its geometry.
  const { places } = preview.layout.frames.wide;
  let delta = 0;
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
    const [start, , end] = places[section.blocks[i].id].area;
    const [top, left, bottom, right] = places[order[i]].area;
    const row = start + delta, next = row + (bottom - top);
    if (row !== top) ops.push({ op: 'place', frame: 'wide', id: order[i], area: [row, left, next, right] });
    delta = next - end;
  }
  return ops;
}

/** Use painted rectangles. A one-row quote can be taller than several rows of body text.
 * Clamp the hit to the first or last slot outside the column, picking the closest edge in a gap.
 * @param {HTMLElement} canvas @param {number} y */
export function articleSlot(canvas, y) {
  const blocks = canvasBlocks(canvas);
  let distance = Infinity, index = -1;
  for (let i = 0; i < blocks.length; i++) {
    const { top, height } = blocks[i].getBoundingClientRect();
    const gap = Math.max(0, top - y, y - top - height);
    if (gap < distance) { distance = gap; index = i; }
    if (gap === 0) break;
  }
  return { index, node: blocks[index] };
}
