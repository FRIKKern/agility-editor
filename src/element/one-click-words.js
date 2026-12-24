// Which blocks, and where in them, one click with the mouse can write (one-click.js).
import { textField, textHost } from '../canvas/text-host.js';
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

/** What a press on `at` is for, or null on a handle. The handles at a block's lower edge reach over its last line, and
 * only a drag uses them: a press that stays still there is for the words under it.
 * @param {HTMLElement} node @param {Element} at @param {{ clientX: number, clientY: number }} where */
export function pressedPart(node, at, { clientX: x, clientY: y }) {
  if (!at.closest('[data-resize], [data-grip]')) return at;
  const host = at.closest('[data-resize=s], [data-resize=se]') && textHost(node), r = host?.getBoundingClientRect();
  return r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ? host : null;
}
