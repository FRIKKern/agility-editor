import { dragAxis } from '../core/gesture/drag-axis.js';
import { articleFlow, articlePlaces } from './article-order.js';
import { canvasBlocks } from './roving.js';

export { articleFlow };

/** @import { Section } from '../model/types.js' */
/** @typedef {import('./article-order.js').OrderOp | import('../ops/move-block.js').MoveBlockOp} FlowOp */

/** Take the destination's ordinal position. Keep each block's height, columns, focal point and z,
 * and each slot's preceding gap. Derived frames follow the changed order without becoming pinned.
 * @param {Section} section @param {string} id @param {number} to @param {string} [frame]
 * @returns {FlowOp[]} */
export function reorderArticle(section, id, to, frame = 'wide') {
  if (!articleFlow(section, frame, id)) return [];
  const order = section.blocks.map(block => block.id);
  const from = order.indexOf(id);
  if (from < 0 || to === from || to < 0 || to >= order.length) return [];
  order.splice(from, 1);
  order.splice(to, 0, id);
  /** @type {FlowOp[]} */
  const ops = [{ op: 'move-block', section: section.id, id, to }];
  ops.push(...articlePlaces(section, order, from, to));
  return ops;
}

/** Use painted rectangles. A one-row quote can be taller than several rows of body text.
 * Clamp the hit to the first or last slot outside the column, picking the closest edge in a gap.
 * @param {HTMLElement} canvas @param {number} y */
function articleSlot(canvas, y) {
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

/** @param {HTMLElement} canvas
 * @param {{origin: {x: number, y: number}, block: HTMLElement}} press
 * @param {PointerEvent} event @param {{x: number, y: number}} point */
export function articleTarget(canvas, press, event, point) {
  const dx = point.x - press.origin.x, dy = point.y - press.origin.y;
  const axis = dragAxis(dx, dy, event.shiftKey);
  if (axis === 'rows') return;
  const slot = articleSlot(canvas, event.clientY);
  if (axis === 'cols' || Math.abs(dy) >= Math.abs(dx) || slot.node !== press.block) return slot;
}
