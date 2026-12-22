// The dashed boxes a drag or a resize shows.

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** `offset`: from the box on the grid to the block as it is drawn.
 * @typedef {{ offset: Box, ghost: HTMLElement | null }} Preview */

const STILL = { x: 0, y: 0, width: 0, height: 0 };

/** @param {HTMLElement} ghost @param {Box} box @param {Box} offset */
function paint(ghost, box, offset) {
  ghost.style.left = `${box.x + offset.x}px`;
  ghost.style.top = `${box.y + offset.y}px`;
  ghost.style.width = `${box.width + offset.width}px`;
  ghost.style.height = `${box.height + offset.height}px`;
}

/** One box for each preview.
 * @param {HTMLElement} canvas @param {Preview[]} previews @param {Box[]} boxes on the grid
 * @param {Box[] | null | undefined} landing where the blocks will be drawn, when that is known
 * @param {Box | null} slot one place in an article for all of them, from the first box: one outline, however many
 * blocks are on their way there */
export function showGhosts(canvas, previews, boxes, landing, slot) {
  previews.forEach((preview, i) => {
    if (slot && i) { preview.ghost?.remove(); preview.ghost = null; return; }
    if (!preview.ghost) {
      const ghost = canvas.ownerDocument.createElement('div');
      ghost.dataset.slot = 'agility-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      preview.ghost = ghost;
      canvas.append(ghost);
    }
    paint(preview.ghost, landing?.[i] ?? boxes[i], landing ? STILL : slot ?? preview.offset);
  });
}
