import { blockWords, hasText, paragraphWords } from './block-words.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { formName } from './form-words.js';
import { listName, listOf } from './list-items.js';

export const NAME_KEYS = ['label', 'title', 'name', 'heading', 'text'];

/**
 * The canvas block group's accessible name, using its type when there are no words.
 * Pass an empty fallback to use only authored words on the published page.
 * @param {import('./types.js').Block} block @param {string} [fallback]
 */
export function canvasLabel(block, fallback = typeName(block.type)) {
  if (block.type === 'form') return formName(block, fallback);
  const paragraph = paragraphWords(block);
  if (paragraph !== undefined && !hasText(paragraph)) {
    return [block.label, block.name].find(hasText)?.trim() ?? fallback;
  }
  const name = [...NAME_KEYS.map((key) => block[key]), paragraph, blockWords(block)?.text].find(hasText);
  if (name) return name.trim();
  const list = listOf(block);
  if (list) return listName(list, fallback);
  if (block.type === 'figure' || block.type === 'image') {
    return [block.alt, block.caption].find(hasText)?.trim() ?? fallback;
  }
  return fallback;
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** @param {string} label */
function cut(label) {
  const chars = [...label.replace(/\s+/g, ' ')];
  return chars.length > 48 ? `${chars.slice(0, 47).join('').replace(/\s+\S*$/, '')}…` : chars.join('');
}

/** A short canvas name for controls and findings.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function blockName(block, doc, fields) {
  try {
    return cut(canvasLabel(displayBlock(/** @type {import('./types.js').Block} */ (block), doc, fields)));
  } catch {
    return typeName(/** @type {{ type?: unknown }} */ (block)?.type);
  }
}
