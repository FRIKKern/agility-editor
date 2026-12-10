import { canvasLabel } from './block-name.js';
import { blockWords, cardWords, cleanWords, hasText, headingWords as authoredHeadingWords, paragraphWords }
  from './block-words.js';
import { displayBlock, readerGap } from './bound-display.js';
import { listOf } from './list-items.js';

/** @typedef {import('./types.js').Block} Block */

export const EMPTY_READER_COPY = 'This page has nothing to show yet.';

/** @param {Record<string, unknown>} section */
export const readerSectionTitle = ({ title, heading }) => cleanWords(title) || cleanWords(heading);

/** @param {Block} block */
export const isAction = ({ type }) => ['action', 'button', 'link'].includes(type);

/** @param {Block} block */
export const isHeading = (block) => !isAction(block) && (block.type === 'heading' || typeof block.heading === 'string');

/** @param {Block} block */
export const headingWords = (block) => authoredHeadingWords(block) ?? canvasLabel(block, '');

/** @param {Block} block */
export const actionWords = (block) => typeof block.text === 'string' ? block.text : canvasLabel(block, '');

/** Whether a text block has nothing to draw for a reader. A canvas label can still name its layer.
 * @param {Block} block */
export function emptyReaderBlock(block) {
  if (isHeading(block)) return !hasText(headingWords(block));
  if (isAction(block)) return !hasText(actionWords(block));
  const list = listOf(block);
  if (list) return list.items.length === 0;
  const prose = blockWords(block);
  if (prose) return !Object.values(prose).some(hasText);
  if (block.type === 'cards' && cardWords(block).length) return false;
  if (['paragraph', 'list', 'cards', 'custom'].includes(block.type)) {
    const words = paragraphWords(block) ?? [block.text, block.content].find((value) => typeof value === 'string');
    return !hasText(words ?? canvasLabel(block, ''));
  }
  return false;
}

/** The block the live page and its proof draw, or undefined for a cell readers will see as empty.
 * @param {Block} block @param {import('./bound-display.js').FieldTitles} [fields] */
export function liveReaderBlock(block, fields) {
  if (block.type === 'video' || readerGap(block, {}, fields).message) return;
  const shown = displayBlock(block, {}, fields);
  if (!emptyReaderBlock(shown)) return shown;
}
