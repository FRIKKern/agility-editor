// The images readers won't see. Web draws a placeholder where the author put a picture whose address the web page
// refuses (`safePageUrl`). Where an accepted address doesn't load, or is http://, which a secure page blocks, the
// browser draws a broken image with its alt text, or nothing when there is none. The Proof lists each as a problem on
// Web, saying what readers see instead, with the field that fixes it.
import { figureSource } from './bound-display.js';
import { imageName, isImageBlock } from './image-name.js';
import { safePageUrl } from './page-url.js';
import { withoutStop } from './short-label.js';

/** @typedef {{ blockId: string, message: string, fix: 'src' }} ImageProblem */

const WHY = {
  refused: () => 'has an address the web page can’t use. Readers won’t see the picture.',
  failed: (/** @type {string} */ seen) => `didn’t load. Readers will see ${seen}.`,
  http: (/** @type {string} */ seen) => `has an http:// address, which secure pages block. Readers may see ${seen}.`,
};

/**
 * An image block with an id as a problem on Web: a plain sentence naming it and why readers won't see it, and `src`,
 * its Image URL field. Without an id, none.
 * @param {unknown} block @param {keyof typeof WHY} why @returns {ImageProblem[]}
 */
export function imageProblem(block, why) {
  const image = /** @type {any} */ (block);
  if (!isImageBlock(image) || typeof image.id !== 'string' || !image.id.trim()) return [];
  const name = withoutStop(imageName(image, ''));
  // What a browser draws for an <img> that fails: its alt text beside a broken-image icon, or nothing for alt="".
  const alt = typeof image.alt === 'string' && image.alt.trim();
  const seen = alt ? 'a broken image with its description' : 'an empty space';
  return [{ blockId: image.id, message: `${name ? `Image “${name}”` : 'An image'} ${WHY[why](seen)}`, fix: 'src' }];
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
 * `problems` in the order of the blocks they name, or as they came when a read fails. None when `problems` is not a
 * readable list. Never throws.
 * @template {{ blockId: string }} P @param {readonly P[]} problems @param {readonly unknown[]} blocks @returns {P[]}
 */
export function inPageOrder(problems, blocks) {
  /** @type {P[]} */ let list;
  try { list = Array.isArray(problems) ? [...problems] : []; } catch { return []; }
  try {
    const at = new Map(blocks.map((block, index) => [/** @type {any} */ (block)?.id, index]));
    return [...list].sort((a, b) => (at.get(a.blockId) ?? blocks.length) - (at.get(b.blockId) ?? blocks.length));
  } catch { return list; }
}
