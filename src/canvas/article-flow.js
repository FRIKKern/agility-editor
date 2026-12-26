import { dragAxis } from '../core/gesture/drag-axis.js';
import { articleFlow, articlePlaces } from './article-order.js';
import { canvasBlocks } from './roving.js';

export { articleFlow };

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

/** Where the blocks stand when none is carried, while they make room (soft-room.js): what the hand passes is counted
 * from there, or they would go back and forth under it.
 * @typedef {Map<Element, { top: number, height: number }>} Rest */

/** Which block the carried ones go past, by the boxes that are drawn: a one-row quote can be taller than several rows
 * of body text. The edge in front decides, as in Fluid's updateMove, and not the hand: on the way down the lower one,
 * on the way up the upper one. Once it has passed the middle of a block, they go in on the other side of it. Up or down
 * is counted on the page, from where they were taken, so nothing but how far they have come moves the place: not where
 * in the block the hand is, and a page that scrolls under it counts as carrying.
 * @param {HTMLElement} canvas @param {number} dy how far they are carried @param {HTMLElement} own the one the hand has
 * @param {string[]} ids all that are carried @param {Rest} [rest] */
function articleSlot(canvas, dy, own, ids, rest) {
  const boxOf = (/** @type {HTMLElement} */ node) => rest?.get(node) ?? node.getBoundingClientRect();
  const blocks = canvasBlocks(canvas), from = blocks.indexOf(own), way = dy < 0 ? -1 : 1;
  const chosen = (/** @type {number} */ i) => ids.includes(blocks[i]?.dataset.blockId ?? '');
  // The hand has the ones that stand together with it as one.
  let front = from, index = from;
  while (chosen(front + way)) front += way;
  const { top, height } = boxOf(blocks[front]), edge = dy + (way < 0 ? top : top + height);
  for (let i = front + way; dy && blocks[i]; i += way) {
    const box = boxOf(blocks[i]), middle = box.top + box.height / 2;
    if (way < 0 ? edge >= middle : edge <= middle) break;
    if (!chosen(i)) index = i;
  }
  return { index, node: blocks[index] };
}

/** @param {HTMLElement} canvas
 * @param {{origin: {x: number, y: number}, block: HTMLElement, context: { ids: string[] },
 *   room?: { rest: Rest } | null}} press @param {PointerEvent} event @param {{x: number, y: number}} point */
export function articleTarget(canvas, press, event, point) {
  const dx = point.x - press.origin.x, dy = point.y - press.origin.y;
  const axis = dragAxis(dx, dy, event.shiftKey);
  if (axis === 'rows') return;
  const slot = articleSlot(canvas, dy, press.block, press.context.ids, press.room?.rest);
  if (axis === 'cols' || Math.abs(dy) >= Math.abs(dx) || slot.node !== press.block) return slot;
}
