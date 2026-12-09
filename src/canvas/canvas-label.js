import { blockWords, hasText, hasWordSource, paragraphWords } from '../model/block-words.js';
import { typeName } from '../model/block-type-name.js';
import { formName } from '../model/form-words.js';
import { listName, listOf } from '../model/list-items.js';
import { figureName } from './figure.js';

export const NAME_KEYS = ['label', 'title', 'name', 'heading', 'text'];

/**
 * The accessible name of the canvas block group, ending in its type's name ('Paragraph'), never its id.
 * @param {import('../model/types.js').Block} block
 */
export function canvasLabel(block) {
  if (block.type === 'form') return formName(block);
  const paragraph = paragraphWords(block);
  if (paragraph !== undefined && !hasText(paragraph)) {
    return [block.label, block.name].find(hasText)?.trim() ?? 'Paragraph';
  }
  const name = [...NAME_KEYS.map((key) => block[key]), paragraph, blockWords(block)?.text].find(hasText);
  if (name) return name.trim();
  if (typeof block.text === 'string' || hasWordSource(block.content)) {
    if (block.type === 'quote') return 'Quote';
    if (block.type === 'callout') return 'Callout';
  }
  const list = listOf(block);
  if (list) return listName(list);
  return figureName(block) ?? typeName(block.type);
}
