// Check page loads each image the saved page shows, to find the ones readers won't see though the web page accepts
// their address. It requests nothing the page itself wouldn't: each image's own address, once, and an http:// address
// not at all, since a secure page blocks it.
import { figureSource, readerState } from '../model/bound-display.js';
import { isImageBlock } from '../model/image-name.js';
import { safePageUrl } from '../model/page-url.js';
import { imageProblem } from '../model/refused-image.js';
import { directBlocks } from './surface-parity-checks.js';

/** How long Check page waits for an image, in ms. One still loading then isn't counted: it may only be slow. */
export const LOAD_WAIT = 5000;

/** @typedef {Pick<Window, 'setTimeout' | 'clearTimeout'> & { Image: new () => HTMLImageElement }} ProbeView */

/**
 * Whether `src` loads in `view`'s document: true, false when it fails, undefined while still loading after `wait`.
 * @param {ProbeView} view @param {string} src @param {number} [wait] @returns {Promise<boolean | undefined>}
 */
export function imageLoads(view, src, wait = LOAD_WAIT) {
  return new Promise((done) => {
    const image = new view.Image();
    /** @param {boolean} [loaded] */
    const end = (loaded) => {
      view.clearTimeout(timer);
      image.onload = image.onerror = null;
      done(loaded);
    };
    const timer = view.setTimeout(() => end(), wait);
    image.onload = () => end(true);
    image.onerror = () => end(false);
    image.src = src;
  });
}

/**
 * The saved page's images readers won't see though the web page accepts their address, in page order: an http://
 * address, and an address that doesn't load. Loads them all at once. Never rejects.
 * @param {ProbeView} view @param {unknown} section
 * @param {import('../model/bound-display.js').FieldTitles} [fields] @param {number} [wait]
 * @param {object} [values] what the fields hold, a filled image's address too
 * @returns {Promise<import('../model/refused-image.js').ImageProblem[]>}
 */
export async function unseenImages(view, section, fields, wait = LOAD_WAIT, values = {}) {
  try {
    const blocks = directBlocks(readerState(/** @type {any} */ (section), fields, values).section);
    const found = await Promise.all(blocks.map(async (block) => {
      const src = isImageBlock(block) ? safePageUrl(figureSource(/** @type {any} */ (block)), true) : '';
      if (!src || !imageProblem(block, 'failed').length) return [];
      if (/^http:/i.test(src)) return imageProblem(block, 'http');
      return await imageLoads(view, src, wait) === false ? imageProblem(block, 'failed') : [];
    }));
    return found.flat();
  } catch { return []; }
}
