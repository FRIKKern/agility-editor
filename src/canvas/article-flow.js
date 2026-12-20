import { canvasBlocks } from './roving.js';

// The starter is a centred 16-track column in the 24-track reference frame. Only take over a move
// when the saved frames already stack in reading order. A custom spread keeps its free grid gestures.
/** @import { Section } from '../model/types.js' */
/** @typedef {import('../ops/place.js').PlaceOp | import('../ops/move-block.js').MoveBlockOp} FlowOp */

/** @param {Section} section */
export function articleFlow({ layout, blocks }) {
  const { wide } = layout.frames;
  if (wide?.cols !== 24 || !wide.ref || !wide.places || layout.relations?.length) return false;
  if (!blocks.some(({ id }) => {
    const area = wide.places[id]?.area;
    return area?.[1] === 5 && area[3] === 21;
  })) return false;
  for (const { places } of Object.values(layout.frames)) {
    if (!places) continue;
    let end = 1;
    for (const { id } of blocks) {
      const area = places[id]?.area;
      if (!area || area[0] < end) return false;
      end = area[2];
    }
  }
  return true;
}

/** Take the destination's ordinal position. Keep each block's height, columns, focal point and z,
 * and each slot's preceding gap. Derived frames follow the changed order without becoming pinned.
 * @param {Section} section @param {string} id @param {number} to @returns {FlowOp[]} */
export function reorderArticle(section, id, to) {
  const order = section.blocks.map(block => block.id);
  const from = order.indexOf(id);
  if (from < 0 || to === from || to < 0 || to >= order.length) return [];
  order.splice(from, 1);
  order.splice(to, 0, id);
  /** @type {FlowOp[]} */
  const ops = [{ op: 'move-block', section: section.id, id, to }];
  for (const [frame, { places }] of Object.entries(section.layout.frames)) {
    if (!places) continue;
    let delta = 0;
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
      const [start, , end] = places[section.blocks[i].id].area;
      const [top, left, bottom, right] = places[order[i]].area;
      const row = start + delta, next = row + (bottom - top);
      if (row !== top) ops.push({ op: 'place', frame, id: order[i], area: [row, left, next, right] });
      delta = next - end;
    }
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
