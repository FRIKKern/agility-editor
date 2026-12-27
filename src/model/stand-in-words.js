// The words the page draws of a paragraph, rich text, text, body or quote that Email doesn't find where it reads such a
// block (prose.js): its `heading`, else, with none in `text` or `content`, a text's `value` or the block's name. Email
// asks for them here, so an older block says in both parts of the message what it says on the page.
import { canvasLabel } from './block-name.js';
import { hasText, hasWordSource } from './block-words.js';
import { ownRecord } from './own-data.js';
import { richText } from './rich-text.js';
import { trimSpace } from './short-label.js';

/** Email's words of `value`. @param {unknown} value */
const said = (value) =>
  trimSpace(typeof value === 'number' || typeof value === 'boolean' ? `${value}` : richText(value));

/** What the page draws of a block with no heading, '' when Email reads the same place. A quote with no by-line either
 * isn't on the page. @param {Record<string, unknown>} block */
function named(block) {
  const { type, text, content, value } = block;
  if (said(text ?? content) || (type === 'quote' && !hasText(block.attribution))) return '';
  if (type === 'paragraph' || type === 'rich-text' || type === 'quote' ? hasWordSource(text) || hasWordSource(content)
    : typeof text === 'string' || typeof content === 'string') return '';
  const own = type === 'text' && text == null && content == null ? richText(value) : '';
  return hasText(own) ? own : canvasLabel(/** @type {import('./types.js').Block} */ (block), '');
}

/** Those words, '' for none, for another block, or when the title or the body says the same; and whether they stand
 * `before` a body that Email has too, else in its place.
 * @param {Record<string, unknown>} block the block's own data @returns {{ words: string, before: boolean }} */
export function standInWords(block) {
  const { type, text, content, heading } = block, quote = type === 'quote';
  const prose = type === 'paragraph' || type === 'rich-text' || type === 'text' || type === 'body';
  if (!prose && !quote) return { words: '', before: false };
  const words = typeof heading === 'string' ? heading : named(block);
  const body = said(text ?? content ?? (quote ? undefined : ownRecord(block.slots).body)), same = trimSpace(words);
  const known = !hasText(words) || same === body || (prose && same === said(block.title));
  return { words: known ? '' : words, before: hasText(body) };
}
