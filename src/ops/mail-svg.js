import { decode } from './mail-entities.js';

// A row opens with its block id (mail-markup.js), so each image belongs to the last id before it.
const PARTS = /data-block-id=\x22([^\x22]*)\x22|<img src=\x22([^\x22]*)\x22/g;

/** Whether an image address names an SVG file, by its path's extension. @param {string} src */
const isSvg = (src) => /\.svg$/i.test(src.split(/[?#]/)[0]) || /^data:image\/svg/i.test(src);

/** The ids of the blocks whose image in the email's HTML is an SVG, in order, each once. Gmail and Outlook do not
 * draw SVG, so Client support lists them (mail-matrix.js). @param {unknown} html @returns {string[]} */
export function svgImages(html) {
  if (typeof html !== 'string') return [];
  /** @type {Set<string>} */ const ids = new Set();
  let blockId = '';
  for (const [, id, src] of html.matchAll(PARTS)) {
    if (id !== undefined) blockId = decode(id);
    else if (blockId && isSvg(decode(src))) ids.add(blockId);
  }
  return [...ids];
}
