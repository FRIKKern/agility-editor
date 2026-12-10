import { blockWords, cardWords, hasText, isMetric, paragraphWords } from './block-words.js';
import { typeName } from './block-type-name.js';
import { displayBlock } from './bound-display.js';
import { formName } from './form-words.js';
import { imageName, isImageBlock } from './image-name.js';
import { listName, listOf } from './list-items.js';
import { shortLabel } from './short-label.js';

export { shortLabel };

const NAME_KEYS = ['label', 'title', 'name', 'heading', 'text'];

/** The editor panel label, falling back to the block ID for other block types.
 * @param {import('./types.js').Block} block */
export function blockLabel(block) {
  if (isImageBlock(block)) return blockName(block);
  if (block.type === 'form') return formName(block);
  for (const key of NAME_KEYS) {
    const val = block[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return paragraphWords(block)?.trim() || block.id;
}

/**
 * The canvas block group's accessible name, using its type when there are no words.
 * Pass an empty fallback to use only authored words on the published page.
 * @param {import('./types.js').Block} block @param {string} [fallback]
 */
export function canvasLabel(block, fallback = typeName(block.type)) {
  if (isImageBlock(block)) return imageName(block, fallback);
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
  return fallback;
}

/** What a canvas block is, said in place of "group": 'Heading block', 'Callout block'; 'Block' for an unknown type.
 * @param {import('./types.js').Block} block */
export function blockRole(block) {
  const type = typeName(block.type);
  return type === 'Block' ? type : `${type} block`;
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
