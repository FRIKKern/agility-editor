import { blockWords, cardWords, hasText, isMetric, paragraphWords } from './block-words.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { formName } from './form-words.js';
import { listName, listOf } from './list-items.js';
import { shortLabel } from './short-label.js';

export { shortLabel };

export const NAME_KEYS = ['label', 'title', 'name', 'heading', 'text'];

/**
 * The canvas block group's accessible name, using its type when there are no words.
 * Pass an empty fallback to use only authored words on the published page.
 * @param {import('./types.js').Block} block @param {string} [fallback]
 */
export function canvasLabel(block, fallback = typeName(block.type)) {
  if (block.type === 'form') return formName(block, fallback);
  if (isMetric(block)) {
    // A metric is named by its figure and its label together, in plain words: "48%, Readers who finish the page".
    const { title, text } = /** @type {import('./block-words.js').BlockWords} */ (blockWords(block));
    const name = [title, text].map((part) => part.trim()).filter(Boolean).join(', ');
    if (name) return name;
  }
  const paragraph = paragraphWords(block);
  if (paragraph !== undefined && !hasText(paragraph)) {
    return [block.label, block.name].find(hasText)?.trim() ?? fallback;
  }
  const name = [...NAME_KEYS.map((key) => block[key]), paragraph, blockWords(block)?.text].find(hasText);
  if (name) return name.trim();
  if (block.type === 'cards') return cardWords(block)[0] ?? fallback;
  const list = listOf(block);
  if (list) return listName(list, fallback);
  if (block.type === 'figure' || block.type === 'image') {
    return [block.alt, block.caption].find(hasText)?.trim() ?? fallback;
  }
  return fallback;
}

/** @typedef {import('./binding.js').DocValues} DocValues */
/** @typedef {import('./bound-display.js').FieldTitles} FieldTitles */

/** A short canvas name for controls and findings.
 * @param {unknown} block @param {DocValues} [doc] @param {FieldTitles} [fields] */
export function blockName(block, doc, fields) {
  try {
    return shortLabel(canvasLabel(displayBlock(/** @type {import('./types.js').Block} */ (block), doc, fields)));
  } catch {
    return typeName(/** @type {{ type?: unknown }} */ (block)?.type);
  }
}
