// The images readers won't see. Web draws a placeholder where the author put a picture whose address the web page
// refuses (`safePageUrl`), and an empty space where an accepted address doesn't load or is http://, which a secure
// page blocks. The Proof lists each as a problem on Web, with the field that fixes it.
import { figureSource } from './bound-display.js';
import { imageName, isImageBlock } from './image-name.js';
import { safePageUrl } from './page-url.js';

/** @typedef {{ blockId: string, message: string, fix: 'src' }} ImageProblem */

const WHY = {
  refused: 'has an address the web page can’t use. Readers won’t see the picture.',
  failed: 'didn’t load. Readers will see an empty space.',
  http: 'has an http:// address, which secure pages block. Readers may see an empty space.',
};

/**
 * An image block with an id as a problem on Web: a plain sentence naming it and why readers won't see it, and `src`,
 * its Image URL field. Without an id, none.
 * @param {unknown} block @param {keyof typeof WHY} why @returns {ImageProblem[]}
 */
export function imageProblem(block, why) {
  const image = /** @type {any} */ (block);
  if (!isImageBlock(image) || typeof image.id !== 'string' || !image.id.trim()) return [];
  const name = imageName(image, '');
  return [{ blockId: image.id, message: `${name ? `Image “${name}”` : 'An image'} ${WHY[why]}`, fix: 'src' }];
}

/**
 * Each image block with an id whose address the web page can't use, in page order. Never throws.
 * @param {readonly unknown[]} blocks @returns {ImageProblem[]}
 */
export function refusedImagesIn(blocks) {
  try {
    return blocks.flatMap((block) => {
      const source = isImageBlock(block) ? figureSource(/** @type {any} */ (block)) : undefined;
      return source && !safePageUrl(source, true) ? imageProblem(block, 'refused') : [];
    });
  } catch { return []; }
}

/**
 * `problems` in the order of the blocks they name. Never throws.
 * @template {{ blockId: string }} P @param {readonly P[]} problems @param {readonly unknown[]} blocks @returns {P[]}
 */
export function inPageOrder(problems, blocks) {
  try {
    const at = new Map(blocks.map((block, index) => [/** @type {any} */ (block)?.id, index]));
    return [...problems].sort((a, b) => (at.get(a.blockId) ?? blocks.length) - (at.get(b.blockId) ?? blocks.length));
  } catch { return [...problems]; }
}
