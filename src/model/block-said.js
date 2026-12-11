// What a screen reader says when focus lands on a canvas block. Chrome builds the group's focus speech from its
// accessible name, then its role description, then its description: "<name>, <role>, <description>". The block's
// type has to come first, so it leads the name, ahead of the block's words cut to 48 graphemes; the role description
// is the plain word "block", so the type is said once: "Heading: Welcome, block, 1 of 4, selected". A block with no
// words is named by its canvas label alone ("Divider", "Image (decorative)"), and one of an unknown type by its words.
// An undo step names its block the same way, with the words in quotes: 'Edited Heading “Harbour notes”'.
import { canvasLabel } from './block-name.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { shortLabel, withoutStop } from './short-label.js';

/** Said in place of "group" for every canvas block; the type is in the name. */
export const BLOCK_ROLE = 'block';

/** The type, then the words cut short, as `words` lays them out. @param {import('./types.js').Block} block
 * @param {(cut: string) => string} words @param {string} gap */
function typed(block, words, gap) {
  const text = canvasLabel(block, '').trim();
  if (!text) return canvasLabel(block);
  const type = typeName(block.type), cut = words(shortLabel(text));
  return type === 'Block' ? cut : `${type}${gap}${cut}`;
}

/** A canvas block's accessible name: its type, then its words cut short. "Heading: Welcome",
 * "Paragraph: Shapes snap to the grid so every edge…", "Image: A triangle centered on a plain background.".
 * @param {import('./types.js').Block} block a block as the canvas shows it */
export function blockSaid(block) {
  return typed(block, (cut) => cut, ': ');
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** The block an undo step names, as the canvas shows it: 'Heading “Harbour notes”', 'Divider'. A name that
 * ends a sentence drops its full stop, as Proof's names do: 'Image “A triangle on a plain background”'.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function stepName(block, doc, fields) {
  try {
    const shown = displayBlock(/** @type {import('./types.js').Block} */ (block), doc, fields);
    return typed(shown, (cut) => `“${withoutStop(cut)}”`, ' ');
  } catch {
    return typeName(/** @type {{ type?: unknown }} */ (block)?.type);
  }
}
