// What Check page lists by block beside its laws: links to a place that isn't on the page, and the blocks and
// references no reader is shown. A sentence each, with the block its Show leads to.
import { blockName } from '../model/block-name.js';
import { deadAnchorLinks } from '../model/heading-anchor.js';
import { figureOfWords } from '../model/plain-block.js';
import { hiddenParts, hiddenWords } from '../model/unknown-blocks.js';

export { deadAnchorLinks };

/** @typedef {import('./proof-note.js').WebProblem} WebProblem */

/** The page's links to a missing link target, named as the Web proof names a block, with Show at Link URL. Never
 * throws. @param {unknown[]} blocks @param {unknown} sectionId @returns {WebProblem[]} */
export function deadLinksIn(blocks, sectionId) {
  try {
    return deadAnchorLinks(/** @type {any[]} */ (blocks), sectionId)
      .map(({ blockId, message }) => ({ blockId, message: `Action ${message}`, fix: 'href' }));
  } catch { return []; }
}

/** The blocks and references of the stored page that no reader is shown, in page order.
 * @param {any[]} blocks @param {import('../model/binding.js').DocValues} values
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @returns {WebProblem[]} */
export const hiddenIn = (blocks, values, fields) => blocks.flatMap((block) => {
  const blockId = block?.id;
  if (typeof blockId !== 'string' || !blockId.trim()) return [];
  return hiddenParts(block).parts.map((part) =>
    ({ blockId, message: hiddenWords(part, blockName(block, values, fields)) }));
});

/** What readers of the page miss. A figure around words has no picture, and Web shows its words: only Email and
 * Terminal miss it. @template {{ block: unknown }} G @param {readonly G[]} [gaps] @returns {G[]} */
export const webGaps = (gaps = []) => gaps.filter(({ block }) => !figureOfWords(block));
