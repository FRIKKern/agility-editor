// How Web draws a figure, on the canvas (DOM) and on the live page (markup) side by side, so the two cannot drift
// and the canvas-vs-live pixel proof holds: the picture, or when there is no source an empty frame in the
// image slot named by its placeholder (`frameWords`), then the figure's own caption. When the page refuses a source
// (`safePageUrl`), both draw that frame: the canvas says why and how to fix it, the live page that the picture can't
// be shown (`UNSHOWN`), then its alt text on a line of its own (`unshownFrame`). `REFUSED_SLOT` marks the canvas's,
// so the pixel proof can draw the live frame in its place. A picture whose address doesn't load keeps its image on
// the canvas, hidden, and the frame says so (`UNLOADED`) where the browser would draw its broken-image icon.
// A figure with no caption words draws no caption: never its id, which is not words a reader wrote. The picture fills
// its figure's width, cropped to 2:1 when the place supplies a focal point.
// A figure keeps its box before its picture loads (media-aspect.js): a shape lock crops the picture to that shape in
// every frame, around the frame's focal point when it has one, and the refused, empty and unloaded frames take the
// same shape; a picture size goes out as width and height, so the browser reserves the picture's own shape. Every
// stylesheet that draws a figure sets `height: auto` on its image, so the height follows the width.
import { figureCaption } from '../model/block-words.js';
import { figureSource, frameWords } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';
import { figureShape } from '../model/media-aspect.js';
import { focalObjectPosition, isFocal } from '../geometry/focal.js';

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

/** @param {readonly [number, number]} ratio */
const ratioStyle = ([width, height]) => `aspect-ratio: ${width} / ${height};`;

/**
 * The image crop declarations for a frame, or '' when the frame has no focal point. The shape is the block's lock,
 * else 2:1. The position is the focal point itself, clamped to the image: a rounded one could crop out a point near an
 * edge of a very wide or tall picture.
 * @param {Place | undefined} place @param {unknown} [block]
 */
export function figureCropStyle(place, block) {
  const focal = place?.focal;
  if (!isFocal(focal)) return '';
  const shape = figureShape(block).lock ?? [FIGURE_CROP_RATIO, 1];
  return `${ratioStyle(shape)} object-fit: cover; object-position: ${focalObjectPosition(focal)};`;
}

/**
 * The image's own declarations, the same in every frame, or '' for its natural shape: a lock crops it to that shape
 * around its centre. A frame with a focal point moves the crop there (`figureCropStyle`, with the same shape).
 * @param {unknown} block
 */
export function figureBoxStyle(block) {
  const { lock } = figureShape(block);
  return lock ? `${ratioStyle(lock)} object-fit: cover;` : '';
}

/**
 * The picture's own size as `[width, height]` attributes, or none. Numbers only, so they need no escaping.
 * @param {unknown} block @returns {[string, string][]}
 */
export function figureSizeAttributes(block) {
  const { size } = figureShape(block);
  return size ? [['width', String(size.width)], ['height', String(size.height)]] : [];
}

/** The same attributes as markup. @param {unknown} block */
const sizeMarkup = (block) => figureSizeAttributes(block).map(([name, value]) => ` ${name}="${value}"`).join('');

/**
 * A frame's style in the image slot: the block's lock when it has one, so a refused or empty picture takes the box
 * the picture would. Without a lock, the stylesheet's 2:1 frame. `box`, when given, is the image's own box instead.
 * @param {unknown} block @param {string} [box]
 */
function frameStyle(block, box) {
  const lock = figureShape(block).lock;
  const shape = box ?? (lock ? ratioStyle(lock) : '');
  return shape ? `${FRAME_STYLE}; ${shape}` : FRAME_STYLE;
}

/**
 * The box an image draws in: its frame crop, its lock, or its picture's own size, so the canvas's unloaded frame
 * keeps it. '' when the image has its natural shape and no size: the stylesheet's frame then.
 * @param {Block} block @param {Place | undefined} place
 */
function drawnBox(block, place) {
  const crop = isFocal(place?.focal), { lock, size } = figureShape(block);
  if (crop) return ratioStyle(lock ?? [FIGURE_CROP_RATIO, 1]);
  if (lock) return ratioStyle(lock);
  return size ? ratioStyle([size.width, size.height]) : '';
}

/** The frame in a canvas figure's image slot, named by its words. @param {Document} doc @param {string} words */
function canvasFrame(doc, words, slot = '', style = FRAME_STYLE) {
  const frame = doc.createElement('div');
  frame.setAttribute('role', 'img');
  frame.setAttribute('aria-label', words);
  frame.setAttribute('style', style);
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
    for (const [name, value] of figureSizeAttributes(block)) img.setAttribute(name, value);
    const crop = figureCropStyle(p, block) || figureBoxStyle(block);
    img.setAttribute('style', crop ? `${IMAGE_STYLE} ${crop}` : IMAGE_STYLE);
    // The image stays, hidden, so its address and alt text are still the block's; the frame says what to do, in the
    // box the picture had, so nothing below it moves.
    img.addEventListener('error', () => {
      if (img.nextElementSibling?.getAttribute('data-slot') === UNLOADED_SLOT) return;
      img.style.display = 'none';
      img.after(canvasFrame(doc, UNLOADED, UNLOADED_SLOT, frameStyle(block, drawnBox(block, p))));
    });
    fig.append(img);
  } else if (words) {
    fig.append(canvasFrame(doc, words, refused ? REFUSED_SLOT : '', frameStyle(block)));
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
  return `<div role="img" aria-label="${escape(label)}" style="${frameStyle(block)}">${words}</div>`;
}

/**
 * The live figure markup with an optional block marker on the picture, or on the figure if there is no picture.
 * @param {Block} block @param {{ src?: string, mark?: string, escape: (text: unknown) => string }} opts
 */
export function figureHtml(block, { src = safePageUrl(figureSource(block), true), mark, escape }) {
  const refused = !src && Boolean(figureSource(block)), words = refused ? '' : frameWords(block);
  const marker = mark ? ` ${mark}` : '', box = figureBoxStyle(block);
  const img = src ? `<img${marker} src="${escape(src)}" alt="${escape(block.alt ?? '')}"${sizeMarkup(block)} `
    + `style="${box ? `${IMAGE_STYLE} ${box}` : IMAGE_STYLE}">` : '';
  const frame = refused ? unshownFrame(block, escape) : words
    ? `<div role="img" aria-label="${escape(words)}" style="${frameStyle(block)}">${escape(words)}</div>` : '';
  const caption = figureCaption(block);
  const foot = caption === undefined ? '' : `<figcaption>${escape(caption)}</figcaption>`;
  return `<figure${img ? '' : marker}>${img}${frame}${foot}</figure>`;
}
