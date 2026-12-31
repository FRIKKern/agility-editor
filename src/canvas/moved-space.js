// The space over each block of a page that is drawn already, when only places in it change: a block carried
// (drop-shown.js) or moved by keys (element/canvas-input.js). It depends on what stands beside and above
// (geometry/row-air.js), so it is worked out for the new places as a whole.
import { canvasRows } from './frames.js';
import { frameAt, paintArea } from './grid.js';
import { canvasBlocks } from './roving.js';

/** Gives every block on `canvas` the space it has on `section`, and returns the rows they stand in.
 * @param {HTMLElement} canvas @param {import('../model/types.js').Section} section with its words: numbers and
 * captions count @param {string} frame @param {number} cols */
export function moveSpace(canvas, section, frame, cols) {
  const { rows, space } = canvasRows(section, frame, cols, true);
  for (const { dataset, style } of canvasBlocks(canvas)) style.marginBlockStart = space(dataset.blockId ?? '');
  return rows;
}

/** Puts the blocks where the plan puts them, without changing their order or touching an open text.
 * @param {HTMLElement} canvas @param {import('../model/types.js').Section} section @param {string} frame */
export function paintPlaces(canvas, section, frame) {
  const rows = moveSpace(canvas, section, frame, frameAt(section, frame).cols);
  const at = new Map(section.blocks.map(({ id }, i) => [id, rows[i].area]));
  for (const node of canvasBlocks(canvas)) {
    const area = at.get(node.dataset.blockId);
    if (area && node.dataset.area !== area.join()) paintArea(node, area);
  }
}
