// What a drag or a resize shows of where it will land: a box, not seen, while an edge is pulled (size-in-hand.js), a
// frame on the grid while a block is carried, and in an article a line, between two others or at its new left side
// (landing-line.js).
import { inSight } from './in-sight.js';

export { edgeScroll } from './edge-scroll.js';
export { holdBlocks } from './held-blocks.js';
export { landingLine } from './landing-line.js';
export { pulledBy, pullSize } from './size-in-hand.js';

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** `home`: the box on the grid when it was taken. `offset`: from the box on the grid to the block as it is drawn.
 * @typedef {{ node: HTMLElement, home: Box, offset: Box, ghost: HTMLElement | null }} Preview */

/** The frame, in px, and its edge, which is seen only where an app shows a scene behind the page. */
const THICK = 3, RIM = 2, EDGE = `0 0 0 ${RIM}px var(--agility-ground,transparent)`;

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

/** What is in the hand lies over all of the page, and the frame over that: drawn once more there, and cut where the
 * page is, by the editor's own edges, its scrollbar and the bars over it.
 * @param {import('./pointer.js').Press} press @param {boolean} shown not while the hand is outside the window */
export function frameAbove({ previews, hold }, shown) {
  if (!shown) for (const { ghost } of previews) ghost.style.visibility = 'hidden';
  // Before anything is in the hand it is seen where it is.
  if (!hold) return;
  const { above } = hold, from = above.getBoundingClientRect(), editor = above.parentElement;
  const page = editor.getBoundingClientRect();
  // One that scrolls sideways (../chrome/viewport-mount.js) shows nothing under its scrollbar. In another the place
  // under the last row may be below the editor's own box, and is seen there.
  const end = editor.style.overflowX === 'auto' ? page.top + editor.clientTop + editor.clientHeight : Infinity;
  previews.forEach(({ ghost }, i) => {
    const at = ghost.getBoundingClientRect(), { width, height, visibility } = ghost.style;
    const { top, bottom } = inSight(above, (Math.max(at.left, page.left) + Math.min(at.right, page.right)) / 2);
    const cut = [top - at.top, at.right - page.right, at.bottom - Math.min(bottom, end), page.left - at.left];
    let frame = /** @type {HTMLElement} */ (above.children[i]);
    if (!frame) {
      frame = /** @type {HTMLElement} */ (ghost.cloneNode());
      delete frame.dataset.slot;
      frame.dataset.ahead = '';
      above.append(frame);
    }
    Object.assign(frame.style, { position: 'absolute', boxSizing: 'border-box', width, height, visibility,
      left: `${at.left - from.left}px`, top: `${at.top - from.top}px`,
      clipPath: `inset(${cut.map((far) => `${Math.max(-RIM, far)}px`).join(' ')})` });
  });
}
