// A block as it is stored, ready for a route that takes a page before its fields are filled in: the mail transform,
// the email's text part and the surface export.
import { displayBlock } from './bound-display.js';
import { readerBlock } from './plain-block.js';

/** The block itself when Email and Terminal read it as it is. Any other gets its field's value first, and only then
 * the words or the spelling they read, so nothing stored under a field is shown.
 * @param {any} block @param {import('./binding.js').DocValues} [doc] @returns {any} */
export function readerShown(block, doc) {
  return readerBlock(block) === block ? block : readerBlock(displayBlock(block, doc));
}
