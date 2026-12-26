// What a drag or a resize shows of where it will land: a box, not seen, while an edge is pulled (size-in-hand.js), a
// frame on the grid while a block is carried, and in an article a line, between two others or at its new left side
// (landing-line.js).
import { paperPast } from './card.js';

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

/** The frame of a place, round the paper that will lie there: what is in the hand lies over all of the page, and would
 * hide a frame that stood on the block's own edge. @param {HTMLElement} ghost @param {number[]} past (`paperPast`) */
function frameIn(ghost, past) {
  const frame = ghost.ownerDocument.createElement('div'), [top, right, bottom, left] = past.map((far) => `${-far}px`);
  Object.assign(frame.style, { position: 'absolute', boxSizing: 'border-box', top, right, bottom, left,
    border: `${THICK}px solid var(--ui-ring-border)`, boxShadow: EDGE });
  ghost.append(frame);
}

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
  // Read once, before anything is put on the page.
  const past = look === 'frame' && !previews[0]?.ghost ? previews.map(({ node }) => paperPast(node, THICK)) : [];
  previews.forEach((preview, i) => {
    if (slot && i) { preview.ghost?.remove(); preview.ghost = null; return; }
    if (!preview.ghost) {
      const ghost = canvas.ownerDocument.createElement('div');
      ghost.dataset.slot = 'agility-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      preview.ghost = ghost;
      if (look !== 'dashed') ghost.style.border = '0';
      if (look === 'frame') frameIn(ghost, past[i]);
      canvas.append(ghost);
    }
    const box = landing?.[i] ?? boxes[i], offset = landing ? STILL : slot ?? preview.offset;
    paint(preview.ghost, box, offset);
    if (look === 'frame') preview.ghost.style.visibility = isHome(preview, box, offset) ? 'hidden' : '';
  });
}
