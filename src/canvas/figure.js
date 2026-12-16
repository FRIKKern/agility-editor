// How Web draws a figure, on the canvas (DOM) and on the live page (markup) side by side, so the two cannot drift
// and the canvas-vs-live pixel proof holds: the picture, or when there is no source an empty frame in the
// image slot named by its placeholder (`frameWords`), then the figure's own caption. When the page refuses a source
// (`safePageUrl`), both draw that frame: the canvas says why and how to fix it, the live page that the picture can't
// be shown (`UNSHOWN`), then its alt text on a line of its own (`unshownFrame`). `REFUSED_SLOT` marks the canvas's,
// so the pixel proof can draw the live frame in its place. A picture whose address doesn't load keeps its image on
// the canvas, hidden, and the frame says so (`UNLOADED`) where the browser would draw its broken-image icon.
// A figure with no caption words draws no caption: never its id, which is not words a reader wrote. The picture fills
// its figure's width, cropped to 2:1 when the place supplies a focal point.
import { figureCaption } from '../model/block-words.js';
import { figureSource, frameWords } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';
import { focalObjectPosition } from '../geometry/focal.js';

export const REFUSED = 'A web page can’t use this Image URL. Use one that starts with https:// or /, or choose a '
  + 'PNG, JPEG, GIF, WebP or AVIF file.';
export const REFUSED_SLOT = 'agility-refused-image';
/** What the canvas says in place of a picture whose address doesn't load. */
export const UNLOADED = 'This picture didn’t load. Check its Image URL, or choose an image from your computer.';
export const UNLOADED_SLOT = 'agility-unloaded-image';
/** What readers see in the image slot of a picture whose address the page refuses. */
export const UNSHOWN = 'This picture can’t be shown.';
const FRAME_STYLE = 'box-sizing: border-box; padding: var(--agility-unit); text-align: center';
const LINE_STYLE = 'display: block';
const IMAGE_STYLE = 'width: 100%;';
/** A focal figure's crop, width over height, in every frame. */
export const FIGURE_CROP_RATIO = 2;

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

/**
 * The image crop declarations for a frame, or '' for its natural shape. The position is the focal point itself,
 * clamped to the image: a rounded one could crop out a point near an edge of a very wide or tall picture.
 * @param {Place | undefined} place
 */
export function figureCropStyle(place) {
  const focal = place?.focal;
  if (!Array.isArray(focal) || focal.length !== 2 || !focal.every(Number.isFinite)) return '';
  return `aspect-ratio: ${FIGURE_CROP_RATIO} / 1; object-fit: cover; object-position: ${focalObjectPosition(focal)};`;
}

/** The frame in a canvas figure's image slot, named by its words. @param {Document} doc @param {string} words */
function canvasFrame(doc, words, slot = '') {
  const frame = doc.createElement('div');
  frame.setAttribute('role', 'img');
  frame.setAttribute('aria-label', words);
  frame.setAttribute('style', FRAME_STYLE);
  if (slot) frame.dataset.slot = slot;
  frame.textContent = words;
  return frame;
}

/** The canvas figure. @param {Document} doc @param {Block} block @param {Place | undefined} p */
export function buildFigure(doc, block, p) {
  const fig = doc.createElement('figure'), source = figureSource(block);
  const src = safePageUrl(source, true), refused = !src && Boolean(source);
  const words = refused ? REFUSED : frameWords(block);
  if (src) {
    const img = doc.createElement('img');
    img.src = src;
    img.alt = typeof block.alt === 'string' ? block.alt : '';
    const crop = figureCropStyle(p);
    img.setAttribute('style', crop ? `${IMAGE_STYLE} ${crop}` : IMAGE_STYLE);
    // The image stays, hidden, so its address and alt text are still the block's; the frame says what to do.
    img.addEventListener('error', () => {
      if (img.nextElementSibling?.getAttribute('data-slot') === UNLOADED_SLOT) return;
      img.style.display = 'none';
      img.after(canvasFrame(doc, UNLOADED, UNLOADED_SLOT));
    });
    fig.append(img);
  } else if (words) {
    fig.append(canvasFrame(doc, words, refused ? REFUSED_SLOT : ''));
  }
  const caption = figureCaption(block);
  if (caption !== undefined) fig.append(Object.assign(doc.createElement('figcaption'), { textContent: caption }));
  return fig;
}

/**
 * The live page's frame for a picture whose address it refuses: `UNSHOWN`, then the alt text on its own line so
 * readers still get the description. Its label is the same words.
 * @param {Block} block @param {(text: unknown) => string} escape
 */
export function unshownFrame(block, escape) {
  const alt = typeof block.alt === 'string' ? block.alt.trim() : '';
  const label = alt ? `${UNSHOWN} ${alt}` : UNSHOWN;
  // One child, so the frame's grid centres the two lines together instead of spreading them over its height.
  const words = alt ? `<span>${escape(UNSHOWN)} <span style="${LINE_STYLE}">${escape(alt)}</span></span>`
    : escape(UNSHOWN);
  return `<div role="img" aria-label="${escape(label)}" style="${FRAME_STYLE}">${words}</div>`;
}

/**
 * The live figure markup with an optional block marker on the picture, or on the figure if there is no picture.
 * @param {Block} block @param {{ src?: string, mark?: string, escape: (text: unknown) => string }} opts
 */
export function figureHtml(block, { src = safePageUrl(figureSource(block), true), mark, escape }) {
  const refused = !src && Boolean(figureSource(block)), words = refused ? '' : frameWords(block);
  const marker = mark ? ` ${mark}` : '';
  const img = src ? `<img${marker} src="${escape(src)}" alt="${escape(block.alt ?? '')}" style="${IMAGE_STYLE}">` : '';
  const frame = refused ? unshownFrame(block, escape) : words
    ? `<div role="img" aria-label="${escape(words)}" style="${FRAME_STYLE}">${escape(words)}</div>` : '';
  const caption = figureCaption(block);
  const foot = caption === undefined ? '' : `<figcaption>${escape(caption)}</figcaption>`;
  return `<figure${img ? '' : marker}>${img}${frame}${foot}</figure>`;
}
