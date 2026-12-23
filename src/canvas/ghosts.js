// The dashed boxes a drag or a resize shows.

/** @typedef {import('../core/gesture/drop.js').Box} Box */
/** `offset`: from the box on the grid to the block as it is drawn, `node`.
 * @typedef {{ node: HTMLElement, offset: Box, ghost: HTMLElement | null }} Preview */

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
 * @param {Box | null} slot where they all land in an article: one outline, however many blocks are on their way */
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
    paint(preview.ghost, slot ?? landing?.[i] ?? boxes[i], slot || landing ? STILL : preview.offset);
  });
}

/** Where the carried blocks will stand once they are past `target`, in one column: right after or before it, with their
 * own heights. What they pass moves up or down by as much.
 * @param {ReturnType<typeof import('./grid-measure.js').measureGrid>} measurement @param {HTMLElement[]} carried
 * @param {HTMLElement} target @returns {Box} */
export function slotBox(measurement, carried, target) {
  const [to, ...own] = [target, ...carried].map((node) => measurement.offset(node, STILL));
  const top = Math.min(...own.map(({ y }) => y)), bottom = Math.max(...own.map(({ y, height }) => y + height));
  const x = Math.min(...own.map((box) => box.x)), right = Math.max(...own.map((box) => box.x + box.width));
  if (carried.includes(target)) return { x, y: top, width: right - x, height: bottom - top };
  // Blocks between them stay where they are, and the carried ones come together.
  const sum = own.reduce((all, box) => all + box.height, measurement.grid.rg * (own.length - 1));
  const together = carried.every((node, i) => !i || carried[i - 1].nextElementSibling === node);
  const height = together ? bottom - top : sum;
  return { x, y: to.y > top ? to.y + to.height - height : to.y, width: right - x, height };
}
