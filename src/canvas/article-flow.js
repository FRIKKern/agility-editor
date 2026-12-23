import { dragAxis } from '../core/gesture/drag-axis.js';
import { articleFlow, articlePlaces } from './article-order.js';
import { placedAsDrawn, withDrawnPlaces } from './phone-places.js';
import { canvasBlocks } from './roving.js';

export { articleFlow };
export { placedAsDrawn, withDrawnPlaces };

/** @import { Section } from '../model/types.js' */
/** @typedef {import('./article-order.js').OrderOp | import('../ops/move-block.js').MoveBlockOp} FlowOp */

const idsOf = (/** @type {Section} */ section) => section.blocks.map(block => block.id);

/** Turns `order` into `next` one block at a time, from the front or from the back.
 * @param {string[]} order @param {string[]} next @param {boolean} front @returns {{ id: string, to: number }[]} */
export function hops(order, next, front) {
  const now = [...order], out = [];
  for (let n = 0; n < next.length; n++) {
    const to = front ? n : next.length - 1 - n, id = next[to];
    if (now[to] === id) continue;
    now.splice(now.indexOf(id), 1);
    now.splice(to, 0, id);
    out.push({ id, to });
  }
  return out;
}

/** The steps to `next`, in the fewest moves: a part that passes one block is that block moving past the part.
 * Keep each block's height, columns, focal point and z, and each slot's preceding gap. Derived frames
 * follow the changed order without becoming pinned.
 * @param {Section} section @param {string[]} ids @param {string[]} next @returns {FlowOp[]} */
function orderOps(section, ids, next) {
  const order = idsOf(section), changed = order.map((id, i) => id === next[i] ? -1 : i).filter(i => i >= 0);
  if (!changed.length) return [];
  const front = hops(order, next, true), back = hops(order, next, false);
  const first = front.length < back.length || (front.length === back.length && ids.includes(front[0].id));
  return [
    ...(first ? front : back).map(({ id, to }) => (
      { op: /** @type {const} */ ('move-block'), section: section.id, id, to })),
    ...articlePlaces(section, next, changed[0], changed[changed.length - 1]),
  ];
}

/** Drop the chosen blocks at `to`, the slot of the block under the pointer, together and in their own order.
 * They go past that block, seen from `id`, the one that was pressed. A slot of their own changes nothing.
 * @param {Section} section @param {string | string[]} chosen @param {number} to @param {string} [frame]
 * @param {string} [id] @returns {FlowOp[]} */
export function reorderArticle(section, chosen, to, frame = 'wide', id = [chosen].flat()[0]) {
  const ids = [chosen].flat(), order = idsOf(section), from = order.indexOf(id), target = order[to];
  if (!articleFlow(section, frame, ids) || from < 0 || target === undefined || ids.includes(target)) return [];
  const next = order.filter(item => !ids.includes(item));
  next.splice(next.indexOf(target) + Number(to > from), 0, ...order.filter(item => ids.includes(item)));
  return orderOps(section, ids, next);
}

/** The same drop, also for a block that has no place of its own on the phone. @type {typeof reorderArticle} */
export const dropInArticle = (section, chosen, to, frame = 'wide', id) => {
  const ids = [chosen].flat();
  return withDrawnPlaces(section, frame, ids, reorderArticle(placedAsDrawn(section, frame, ids), ids, to, frame, id));
};

/** Move the chosen blocks past one block, up (-1) or down (1). Blocks between them stay between them. When one
 * of them has nowhere to go, all of them stay, so the part never closes up at an edge.
 * @param {Section} section @param {string[]} ids @param {number} step @param {string} [frame]
 * @returns {FlowOp[]} */
export function stepArticle(section, ids, step, frame = 'wide') {
  if (!articleFlow(section, frame, ids)) return [];
  const next = idsOf(section), last = next.length - 1;
  if (ids.includes(next[step < 0 ? 0 : last])) return [];
  for (let i = step < 0 ? 1 : last - 1; i >= 0 && i <= last; i -= step) {
    if (ids.includes(next[i])) [next[i], next[i + step]] = [next[i + step], next[i]];
  }
  return orderOps(section, ids, next);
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

/** A block goes past another once it is held over its far half, as on a page with columns. Until then it lands before
 * it, and a long text far below never comes between. @param {HTMLElement} canvas
 * @param {ReturnType<typeof articleSlot>} slot @param {HTMLElement} block @param {number} y */
function pastMiddle(canvas, slot, block, y) {
  const blocks = canvasBlocks(canvas), step = Math.sign(slot.index - blocks.indexOf(block));
  if (!step || !slot.node) return slot;
  const { top, height } = slot.node.getBoundingClientRect();
  if ((y - top - height / 2) * step > -1) return slot; // A pixel for what the browser rounds.
  return { index: slot.index - step, node: blocks[slot.index - step] };
}

/** @param {HTMLElement} canvas
 * @param {{origin: {x: number, y: number}, block: HTMLElement}} press
 * @param {PointerEvent} event @param {{x: number, y: number}} point */
export function articleTarget(canvas, press, event, point) {
  const dx = point.x - press.origin.x, dy = point.y - press.origin.y;
  const axis = dragAxis(dx, dy, event.shiftKey);
  if (axis === 'rows') return;
  const slot = pastMiddle(canvas, articleSlot(canvas, event.clientY), press.block, event.clientY);
  if (axis === 'cols' || Math.abs(dy) >= Math.abs(dx) || slot.node !== press.block) return slot;
}
