// What a drag or a resize shows of where it will land: a dashed box while an edge is pulled, a frame on the grid while
// a block is carried, and in an article, where it goes between two others, a line there.
import { liveBlock } from './canvas-focus.js';

export { edgeScroll } from './edge-scroll.js';
export { holdBlocks } from './held-blocks.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** `home`: the box on the grid when it was taken. `offset`: from the box on the grid to the block as it is drawn.
 * @typedef {{ node: HTMLElement, home: Box, offset: Box, ghost: HTMLElement | null }} Preview */

/** The line and the frame, in px. */
const THICK = 3;

const STILL = { x: 0, y: 0, width: 0, height: 0 };

/** @param {HTMLElement} ghost @param {Box} box @param {Box} offset */
function paint(ghost, box, offset) {
  ghost.style.left = `${box.x + offset.x}px`;
  ghost.style.top = `${box.y + offset.y}px`;
  ghost.style.width = `${box.width + offset.width}px`;
  ghost.style.height = `${box.height + offset.height}px`;
}

/** Whether the frame would stand where the block does: that says nothing.
 * @param {Preview} preview @param {Box} box @param {Box} offset */
const isHome = ({ home, offset: own }, box, offset) =>
  Math.hypot(box.x + offset.x - home.x - own.x, box.y + offset.y - home.y - own.y) < 2;

/** One box for each preview.
 * @param {HTMLElement} canvas @param {Preview[]} previews @param {Box[]} boxes on the grid
 * @param {Box[] | null | undefined} landing where the blocks will be drawn, when that is known
 * @param {Box | null} slot one place in an article for all of them, from the first box: one outline, however many
 * blocks are on their way there @param {'dashed' | 'frame'} look */
export function showGhosts(canvas, previews, boxes, landing, slot, look) {
  previews.forEach((preview, i) => {
    if (slot && i) { preview.ghost?.remove(); preview.ghost = null; return; }
    if (!preview.ghost) {
      const ghost = canvas.ownerDocument.createElement('div');
      ghost.dataset.slot = 'agility-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      if (look === 'frame') ghost.style.border = `${THICK}px solid var(--ui-ring-border)`;
      preview.ghost = ghost;
      canvas.append(ghost);
    }
    const box = landing?.[i] ?? boxes[i], offset = landing ? STILL : slot ?? preview.offset;
    paint(preview.ghost, box, offset);
    if (look === 'frame') preview.ghost.style.visibility = isHome(preview, box, offset) ? 'hidden' : '';
  });
}

/** In an article the box is the block whose place is taken. Seen of it is a line, as wide as its words, on the side
 * where the carried block goes in, and nothing over their own place.
 * @param {{ slot?: { index: number, node: HTMLElement }, blockId: string, previews: Preview[],
 *   context: { section: import('../model/types.js').Section } }} press */
export function landingLine({ slot, blockId, previews, context }) {
  const [{ ghost }] = previews, node = slot && liveBlock(slot.node.parentElement, slot.node);
  if (!ghost || !node) return;
  const own = context.section.blocks.findIndex(({ id }) => id === blockId), before = slot.index < own;
  const line = /** @type {HTMLElement} */ (ghost.firstElementChild ?? ghost.ownerDocument.createElement('div'));
  if (!line.parentElement) ghost.append(line);
  ghost.style.border = '0';
  const at = previews.some((each) => each.node === node) ? 'none' : `${slot.index} ${before}`;
  if (line.dataset.at === at) return;
  line.dataset.at = at;
  const words = (node.firstElementChild ?? node).getBoundingClientRect(), box = node.getBoundingClientRect();
  line.style.cssText = `position:absolute;height:${THICK}px;background:var(--ui-ring-border);border-radius:2px;`
    + `left:${words.left - box.left}px;width:${words.width}px;${before ? 'top' : 'bottom'}:${-THICK / 2}px;`
    + (at === 'none' ? 'display:none' : '');
}
