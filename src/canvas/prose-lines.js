// Leave cards, columns, media and tables to the projected catalog tree. Extra prose lines
// here would make usesCatalog mistake stored slots for already visible paragraphs.
import { richText } from '../model/rich-text.js';
export { codePieces } from '../model/rich-text.js';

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
