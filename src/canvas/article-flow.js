import { dragAxis } from '../core/gesture/drag-axis.js';
import { ARTICLE_LEFT, ARTICLE_RIGHT, articleColumn } from '../model/article.js';
import { placeOf } from './frames.js';
import { canvasBlocks } from './roving.js';

/** @import { Section } from '../model/types.js' */
/** @typedef {import('../ops/place.js').PlaceOp | import('../ops/move-block.js').MoveBlockOp} FlowOp */

/** Reordering writes the reference in reading order. Require actual, ordered slots before doing that.
 * This permission never changes the page's presentation or the palette. A pinned secondary frame
 * remains independent, and a relation or hand-positioned grid keeps its ordinary place controls.
 * @param {Section} section @param {string} [frameName] */
export function articleFlow(section, frameName = 'wide') {
  if (!articleColumn(section)) return false;
  const { frames, relations } = section.layout;
  const { wide } = frames, frame = frames[frameName];
  if (!wide?.ref || wide.cols !== 24 || !wide.places || wide.pin || relations?.length) return false;
  if (frameName !== 'wide' && (frame?.pin || frame?.places)) return false;
  let end = 1;
  for (const { id } of section.blocks) {
    const area = placeOf(wide.places, id)?.area;
    if (!area || area[0] < end || area[1] < ARTICLE_LEFT || area[3] > ARTICLE_RIGHT) return false;
    end = area[2];
  }
  return section.blocks.length > 0;
}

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

// The last pointermove determines the lock the author saw. Shift may be released before pointerup.
/** @param {HTMLElement} canvas
 * @param {{origin: {x: number, y: number}, block: HTMLElement, axis?: ReturnType<typeof dragAxis>}} press
 * @param {PointerEvent} event @param {{x: number, y: number}} point */
export function articleTarget(canvas, press, event, point) {
  const dx = point.x - press.origin.x, dy = point.y - press.origin.y;
  if (event.type !== 'pointerup' || press.axis === undefined) press.axis = dragAxis(dx, dy, event.shiftKey);
  if (press.axis === 'rows') return;
  const slot = articleSlot(canvas, event.clientY);
  if (press.axis === 'cols' || Math.abs(dy) >= Math.abs(dx) || slot.node !== press.block) return slot;
}
