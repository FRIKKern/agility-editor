// What a screen reader says when focus lands on a canvas block. Chrome builds the group's focus speech from its
// accessible name, then its role description, then its description: "<name>, <role>, <description>". The block's
// type has to come first, so it leads the name, ahead of the block's words cut to 48 graphemes; the role description
// is the plain word "block", so the type is said once: "Heading: Welcome, block, 1 of 4, selected". A block with no
// words is named by its canvas label alone ("Divider", "Image (decorative)"), and one of an unknown type by its words.
import { canvasLabel } from './block-name.js';
import { typeName } from './block-type-name.js';
import { shortLabel } from './short-label.js';

/** Said in place of "group" for every canvas block; the type is in the name. */
export const BLOCK_ROLE = 'block';

/** A canvas block's accessible name: its type, then its words cut short. "Heading: Welcome",
 * "Paragraph: Shapes snap to the grid so every edge…", "Image: Triangle study".
 * @param {import('./types.js').Block} block a block as the canvas shows it */
export function blockSaid(block) {
  const words = canvasLabel(block, '').trim();
  if (!words) return canvasLabel(block);
  const type = typeName(block.type), cut = shortLabel(words);
  return type === 'Block' ? cut : `${type}: ${cut}`;
}
