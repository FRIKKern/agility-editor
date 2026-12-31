// Leave cards, columns, media and tables to the projected catalog tree. Extra prose lines
// here would make usesCatalog mistake stored slots for already visible paragraphs.
import { hasText } from '../model/block-words.js';
import { isList } from '../model/own-data.js';
import { richText, unboundText } from '../model/rich-text.js';

/** @param {import('../model/types.js').Block} block */
export function extraLines(block) {
  /** @type {string[]} */ const lines = [];
  /** @param {unknown} value */
  const add = (value) => {
    const text = richText(value);
    if (text) lines.push(text);
  };
  switch (block.type) {
    case 'code': add(block.code ?? block.value); break;
    case 'embed':
      add(block.title);
      add(block.caption);
      break;
    case 'rich-text': add(block.text ?? block.content); break;
    case 'text': add(block.text ?? block.content ?? block.value); break;
  }
  return lines;
}

/** The words of a code block kept as a list in `text` or `content`, with their lines and spaces. '' when it has none,
 * or when a part of it, or the block, takes its words from a field. @param {import('../model/types.js').Block} block */
export function codePieces(block) {
  const { text, content } = block;
  if (block.type !== 'code' || block.binding || typeof text === 'string' || typeof content === 'string') return '';
  const first = isList(text) ? unboundText(text) : '';
  if (first === undefined || hasText(first)) return first ?? '';
  const words = isList(content) ? unboundText(content) : '';
  return hasText(words) ? words : '';
}
