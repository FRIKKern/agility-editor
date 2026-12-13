// Where a moved block lands once the rows it leaves empty close (PR 433), in the words a keyboard move says
// (element/move-said.js) and Layout's Apply says too (chrome/block-inspector-place.js): why a block moved to row 2
// under an empty row 1 is in row 1.
import { resolvePlaces } from './grid.js';

/** @typedef {import('../model/types.js').Section} Section */

const closes = (/** @type {number} */ up) =>
  up === 1 ? 'The empty row above it closes.' : `The ${up} empty rows above it close.`;

/** Where block `id` starts in `section`, and the rows that closed above it since `open`, the same move with its
 * empty rows still there; '' when none closed. @param {Section} section @param {string} frame @param {string} id
 * @param {Section} open */
export function landedSaid(section, frame, id, open) {
  const area = resolvePlaces(section, frame)[id]?.area, was = resolvePlaces(open, frame)[id]?.area;
  const up = area && was ? was[0] - area[0] : 0;
  return up > 0 ? `Row ${area[0]}, column ${area[1]}. ${closes(up)}` : '';
}
