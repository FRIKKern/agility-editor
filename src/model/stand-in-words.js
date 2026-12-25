// The words the page draws of a paragraph, rich text, text or body that has none in `text` or `content` (prose.js):
// its `heading`, else a text's `value`, else the block's name. Email asks for them here, so an older block says
// the same in both parts of the message as on the page.
import { canvasLabel } from './block-name.js';
import { hasText, hasWordSource } from './block-words.js';
import { ownRecord } from './own-data.js';
import { richText } from './rich-text.js';

/** Whether Email has words of `value`. @param {unknown} value */
const says = (value) => typeof value === 'number' || typeof value === 'boolean' || hasText(richText(value));

/** Those words, or '' for another block and for one with words that Email says: its title, its text or a body slot.
 * @param {Record<string, unknown>} block the block's own data */
export function standInWords(block) {
  const { type, text, content, value, heading } = block;
  if (type === 'paragraph' || type === 'rich-text') {
    if (hasWordSource(text) || hasWordSource(content)) return '';
  } else if ((type !== 'text' && type !== 'body') || typeof text === 'string' || typeof content === 'string') return '';
  if (says(block.title) || says(text ?? content ?? ownRecord(block.slots).body)) return '';
  if (typeof heading === 'string') return heading;
  const own = type === 'text' && text == null && content == null ? richText(value) : '';
  return hasText(own) ? own : canvasLabel(/** @type {import('./types.js').Block} */ (block), '');
}
