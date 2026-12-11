// The images whose address the web page refuses (`safePageUrl`): Web draws a placeholder where the author put a
// picture, so the Proof lists each as a problem on Web, with the field that fixes it.
import { figureSource } from './bound-display.js';
import { imageName, isImageBlock } from './image-name.js';
import { safePageUrl } from './page-url.js';
import { withoutStop } from './short-label.js';

/**
 * Each image block with an id whose address the web page can't use, in page order: a plain sentence naming it, and
 * `src`, its Image URL field. Never throws.
 * @param {readonly unknown[]} blocks @returns {{ blockId: string, message: string, fix: 'src' }[]}
 */
export function refusedImagesIn(blocks) {
  try {
    return blocks.flatMap((block) => {
      if (!isImageBlock(block)) return [];
      const image = /** @type {any} */ (block);
      const source = figureSource(image);
      if (!source || safePageUrl(source, true) || typeof image.id !== 'string' || !image.id.trim()) return [];
      const name = withoutStop(imageName(image, ''));
      const message = `${name ? `Image “${name}”` : 'An image'} has an address the web page can’t use.`
        + ' Readers won’t see the picture.';
      return [{ blockId: image.id, message, fix: /** @type {const} */ ('src') }];
    });
  } catch { return []; }
}
