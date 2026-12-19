// The generic paragraph fallback also carries authored words in structured slots. Keep separate
// cells, columns and captions on separate lines so a narrow run only shortens its own column.
import { ownItems, ownRecord } from '../model/own-data.js';
import { richText } from '../model/rich-text.js';

/** @param {import('../model/types.js').Block} block */
export function extraLines(block) {
  /** @type {string[]} */ const lines = [];
  /** @param {unknown} value */
  const add = (value) => {
    const text = richText(value);
    if (text) lines.push(text);
  };
  switch (block.type) {
    case 'card': {
      const slots = ownRecord(block.slots);
      add(slots.title);
      add(slots.body);
      break;
    }
    case 'code': add(block.code ?? block.value); break;
    case 'media': add(block.caption); break;
    case 'embed':
      add(block.title);
      add(block.caption);
      break;
    case 'rich-text':
    case 'text': add(block.text ?? block.content); break;
    case 'columns':
      for (const [, column] of ownItems(block.columns)) {
        const data = ownRecord(column);
        add(data.blocks ?? data.children ?? column);
      }
      break;
    case 'table':
      for (const [, column] of ownItems(block.columns)) add(ownRecord(column).header ?? column);
      for (const [, row] of ownItems(block.rows)) {
        for (const [, cell] of ownItems(ownRecord(row).cells ?? row)) add(cell);
      }
  }
  return lines;
}
