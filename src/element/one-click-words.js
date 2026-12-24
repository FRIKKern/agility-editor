// Which blocks, and where in them, one click with the mouse can write (one-click.js).
import { textField } from '../canvas/text-host.js';
import { hasText } from '../model/block-words.js';

/** Whether a click can write in `block`. @param {import('../model/types.js').Block | undefined} block */
export function takesWords(block) {
  const field = textField(block);
  return /^(heading|quote|text)$/.test(field ?? '') || (field === 'caption' && block?.binding == null);
}

/** Whether `at` is a picture, or anything else of its block but the words of its caption.
 * @param {import('../model/types.js').Block | undefined} block @param {Element} at */
export const besideCaption = (block, at) => textField(block) === 'caption'
  && !hasText(at.closest('figcaption')?.textContent);

/** Whether the text of `block` can have several lines. @param {import('../model/types.js').Block | undefined} block */
export const hasLines = (block) => !/^(heading|caption)$/.test(textField(block) ?? '');
