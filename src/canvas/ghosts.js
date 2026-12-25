// What a drag or a resize shows of where it will land: a box, not seen, while an edge is pulled (size-in-hand.js), a
// frame on the grid while a block is carried, and in an article a line, between two others or at its new left side
// (landing-line.js).
export { edgeScroll } from './edge-scroll.js';
export { holdBlocks } from './held-blocks.js';
export { landingLine } from './landing-line.js';
export { pulledBy, pullSize } from './size-in-hand.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** `home`: the box on the grid when it was taken. `offset`: from the box on the grid to the block as it is drawn.
 * @typedef {{ node: HTMLElement, home: Box, offset: Box, ghost: HTMLElement | null }} Preview */

/** The frame, in px, and its edge, which is seen only where an app shows a scene behind the page. */
const THICK = 3, EDGE = '0 0 0 2px var(--agility-ground,transparent)';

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
 * blocks are on their way there @param {'dashed' | 'frame' | 'line'} look */
export function showGhosts(canvas, previews, boxes, landing, slot, look) {
  previews.forEach((preview, i) => {
    if (slot && i) { preview.ghost?.remove(); preview.ghost = null; return; }
    if (!preview.ghost) {
      const ghost = canvas.ownerDocument.createElement('div');
      ghost.dataset.slot = 'agility-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      preview.ghost = ghost;
      canvas.append(ghost);
    }
    if (look !== 'dashed') {
      preview.ghost.style.border = look === 'frame' ? `${THICK}px solid var(--ui-ring-border)` : '0';
      preview.ghost.style.boxShadow = look === 'frame' ? EDGE : '';
    }
    const box = landing?.[i] ?? boxes[i], offset = landing ? STILL : slot ?? preview.offset;
    paint(preview.ghost, box, offset);
    if (look === 'frame') preview.ghost.style.visibility = isHome(preview, box, offset) ? 'hidden' : '';
  });
}
