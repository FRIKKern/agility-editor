import { blockWords, hasText, hasWordSource, paragraphWords } from '../model/block-words.js';
import { figureName } from './figure.js';

/** The accessible name of the canvas block group. @param {import('../model/types.js').Block} block */
export function canvasLabel(block) {
  const paragraph = paragraphWords(block);
  if (paragraph !== undefined && !hasText(paragraph)) {
    return [block.label, block.name].find(hasText)?.trim() ?? 'Paragraph';
  }
  const name = [block.label, block.title, block.name, block.heading, block.text, paragraph,
    blockWords(block)?.text].find(hasText);
  if (name) return name.trim();
  if (typeof block.text === 'string' || hasWordSource(block.content)) {
    if (block.type === 'quote') return 'Quote';
    if (block.type === 'callout') return 'Callout';
  }
  return figureName(block) ?? block.id;
}
