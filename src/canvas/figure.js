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
// Every block, place and option is read once per call as own data (figure-read.js), with every built-in taken at load.
import { measureNode, measureStyle, measureRun, needsMeasure } from './reader-type.js';
import { figureCaption } from '../model/block-words.js';
import { safePageUrl } from '../model/page-url.js';
import { focalPosition, readFigure, readFocal, record, safeEscape } from './figure-read.js';

export const REFUSED = 'A web page can’t use this Image URL. Use one that starts with https:// or /, or choose a '
  + 'PNG, JPEG, GIF, WebP or AVIF file.';
export const REFUSED_SLOT = 'agility-refused-image';
/** What the canvas says in place of a picture whose address doesn't load. */
export const UNLOADED = 'This picture didn’t load. Check its Image URL, or choose an image from your computer.';
export const UNLOADED_SLOT = 'agility-unloaded-image';
/** What readers see in the image slot of a picture whose address the page refuses. */
export const UNSHOWN = 'This picture can’t be shown.';
const apply = Reflect.apply, trim = String.prototype.trim;
const FRAME_STYLE = 'box-sizing: border-box; padding: var(--agility-unit); text-align: center';
// On a failed request the browser draws generated content inside the image. Give the
// description its own column. The sizing copy reserves its height only when loading fails.
/** @param {unknown} alt @param {string} style */
export function imageStyle(alt, style) {
  const measure = measureRun(alt);
  if (measure) {
    const track = measure.spacing ? `--agility-alt-spacing: ${measure.spacing}; ` : '';
    return ` data-measured-alt style="--agility-alt: ${measure.size}; ${track}${style}"`;
  }
  return style ? ` style="${style}"` : '';
}

/** @param {string} scope */
export const failedAltCss = (scope) => `
${scope} img[data-measured-alt] { font-size: 0; line-height: 0; }
${scope} img[data-measured-alt]::before,
${scope} img[data-measured-alt]::after {
  content: '${UNSHOWN}' '\\A' attr(alt) / '';
  display: grid; grid-template-columns: min(100%, var(--agility-alt)); place-content: center;
  padding: var(--agility-unit); border: 1px dashed; box-sizing: border-box; text-align: center;
  font-size: var(--agility-type-body, 1rem);
  letter-spacing: var(--agility-alt-spacing, normal);
  white-space: pre-line; overflow-wrap: anywhere; line-height: 1.5;
}
${scope} img[data-measured-alt]::before { visibility: hidden; }
${scope} img[data-measured-alt]::after {
  position: absolute; inset: 0;
  background: var(--ui-background, Canvas); color: var(--ui-foreground, CanvasText);
}`;
const IMAGE_STYLE = 'width: 100%;';
/** A focal figure's crop, width over height, in every frame. */
export const FIGURE_CROP_RATIO = 2;

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */
/** @typedef {import('./figure-read.js').FigureRead} FigureRead */
/** @typedef {import('./figure-read.js').Ratio} Ratio */
/** @typedef {import('./figure-read.js').FocalRead} FocalRead */

/** @param {Ratio} ratio */
const ratioStyle = (ratio) => `aspect-ratio: ${ratio[0]} / ${ratio[1]};`;

/** The crop declarations for a focal point, or ''. @param {FocalRead | null} focal @param {FigureRead} fig */
function cropOf(focal, fig) {
  if (!focal) return '';
  const shape = ratioStyle(fig.lock ?? [FIGURE_CROP_RATIO, 1]);
  return `${shape} object-fit: cover; object-position: ${focalPosition(focal)};`;
}

/**
 * The image crop declarations for a frame, or '' when the frame has no focal point. The shape is the block's lock,
 * else 2:1. The position is the focal point itself, clamped to the image: a rounded one could crop out a point near an
 * edge of a very wide or tall picture.
 * @param {Place | undefined} place @param {unknown} [block]
 */
export const figureCropStyle = (place, block) => cropOf(readFocal(place), readFigure(block));

/** @param {FigureRead} fig */
const boxOf = (fig) => fig.lock ? `${ratioStyle(fig.lock)} object-fit: cover;` : '';

/**
 * The image's own declarations, the same in every frame, or '' for its natural shape: a lock crops it to that shape
 * around its centre. A frame with a focal point moves the crop there (`figureCropStyle`, with the same shape).
 * @param {unknown} block
 */
export const figureBoxStyle = (block) => boxOf(readFigure(block));

/** @param {FigureRead} fig @returns {[string, string][]} */
function sizeOf(fig) {
  const size = fig.size;
  return size ? [['width', `${size.width}`], ['height', `${size.height}`]] : [];
}

/**
 * The picture's own size as `[width, height]` attributes, or none. Numbers only, so they need no escaping.
 * @param {unknown} block @returns {[string, string][]}
 */
export const figureSizeAttributes = (block) => sizeOf(readFigure(block));

/** The same attributes as markup. @param {FigureRead} fig */
const sizeMarkup = (fig) => fig.size ? ` width="${fig.size.width}" height="${fig.size.height}"` : '';

/**
 * A frame's style in the image slot: the block's lock when it has one, so a refused or empty picture takes the box
 * the picture would. Without a lock, the stylesheet's 2:1 frame. `box`, when given, is the image's own box instead.
 * @param {FigureRead} fig @param {string} [box]
 */
function frameStyle(fig, box) {
  const shape = box ?? (fig.lock ? ratioStyle(fig.lock) : '');
  return shape ? `${FRAME_STYLE}; ${shape}` : FRAME_STYLE;
}

/**
 * The box an image draws in: its frame crop, its lock, or its picture's own size, so the canvas's unloaded frame
 * keeps it. '' when the image has its natural shape and no size: the stylesheet's frame then.
 * @param {FigureRead} fig @param {FocalRead | null} focal
 */
function drawnBox(fig, focal) {
  if (focal) return ratioStyle(fig.lock ?? [FIGURE_CROP_RATIO, 1]);
  if (fig.lock) return ratioStyle(fig.lock);
  return fig.size ? ratioStyle([fig.size.width, fig.size.height]) : '';
}

/** The frame in a canvas figure's image slot, named by its words. @param {Document} doc @param {string} words */
function canvasFrame(doc, words, slot = '', style = FRAME_STYLE) {
  const frame = doc.createElement('div');
  frame.setAttribute('role', 'img');
  frame.setAttribute('aria-label', words);
  frame.setAttribute('style', style);
  if (slot) frame.setAttribute('data-slot', slot);
  const line = needsMeasure(words) ? frame.appendChild(doc.createElement('span')) : frame;
  if (line !== frame) measureNode(line, words);
  line.textContent = words;
  return frame;
}

/** The canvas figure. @param {Document} doc @param {Block} block @param {Place | undefined} p */
export function buildFigure(doc, block, p) {
  const fig = readFigure(block), focal = readFocal(p), figure = doc.createElement('figure');
  const src = safePageUrl(fig.source, true), refused = !src && fig.source !== undefined;
  const words = refused ? REFUSED : fig.words;
  if (src) {
    const img = doc.createElement('img'), size = sizeOf(fig), alt = fig.data.alt;
    img.setAttribute('src', src);
    img.setAttribute('alt', typeof alt === 'string' ? alt : '');
    for (let i = 0; i < size.length; i++) img.setAttribute(size[i][0], size[i][1]);
    const crop = cropOf(focal, fig) || boxOf(fig), box = drawnBox(fig, focal);
    img.setAttribute('style', crop ? `${IMAGE_STYLE} ${crop}` : IMAGE_STYLE);
    // The image stays, hidden, so its address and alt text are still the block's; the frame says what to do, in the
    // box the picture had, so nothing below it moves.
    img.addEventListener('error', () => {
      if (img.nextElementSibling?.getAttribute('data-slot') === UNLOADED_SLOT) return;
      img.style.display = 'none';
      img.after(canvasFrame(doc, UNLOADED, UNLOADED_SLOT, frameStyle(fig, box)));
    });
    figure.append(img);
  } else if (words) {
    figure.append(canvasFrame(doc, words, refused ? REFUSED_SLOT : '', frameStyle(fig)));
  }
  const caption = figureCaption(fig.data);
  if (caption !== undefined) {
    const foot = doc.createElement('figcaption');
    foot.textContent = caption;
    measureNode(foot, caption);
    figure.append(foot);
  }
  return figure;
}

/** @param {FigureRead} fig @param {(text: unknown) => string} say */
function unshown(fig, say) {
  const own = fig.data.alt, alt = typeof own === 'string' ? apply(trim, own, []) : '';
  const label = alt ? `${UNSHOWN} ${alt}` : UNSHOWN;
  // One child, so the frame's grid centres the two lines together instead of spreading them over its height.
  const style = measureStyle(alt, needsMeasure(alt) ? 'display: block;' : 'display: block');
  const words = alt ? `<span>${say(UNSHOWN)} <span${style}>${say(alt)}</span></span>` : say(UNSHOWN);
  return `<div role="img" aria-label="${say(label)}" style="${frameStyle(fig)}">${words}</div>`;
}

/**
 * The live page's frame for a picture whose address it refuses: `UNSHOWN`, then the alt text on its own line so
 * readers still get the description. Its label is the same words.
 * @param {Block} block @param {(text: unknown) => string} escape
 */
export const unshownFrame = (block, escape) => unshown(readFigure(block), safeEscape(escape));

/**
 * The live figure markup with an optional block marker on the picture, or on the figure if there is no picture.
 * @param {Block} block @param {{ src?: string, mark?: string, escape: (text: unknown) => string }} opts
 */
export function figureHtml(block, opts) {
  const fig = readFigure(block), o = record(opts), say = safeEscape(o.escape);
  const own = o.src, alt = fig.data.alt;
  const src = own === undefined ? safePageUrl(fig.source, true) : typeof own === 'string' ? own : '';
  const refused = !src && fig.source !== undefined, words = refused ? '' : fig.words;
  const marker = typeof o.mark === 'string' && o.mark ? ` ${o.mark}` : '', box = boxOf(fig);
  const text = typeof alt === 'string' ? alt : '';
  const description = needsMeasure(words) ? `<span${measureStyle(words)}>${say(words)}</span>` : words && say(words);
  const style = src && imageStyle(text, box ? `${IMAGE_STYLE} ${box}` : IMAGE_STYLE);
  const img = src ? `<img${marker} src="${say(src)}" alt="${say(text)}"${sizeMarkup(fig)}${style}>` : '';
  const frame = refused ? unshown(fig, say) : words
    ? `<div role="img" aria-label="${say(words)}" style="${frameStyle(fig)}">${description}</div>` : '';
  const caption = figureCaption(fig.data);
  const foot = caption === undefined ? '' : `<figcaption${measureStyle(caption)}>${say(caption)}</figcaption>`;
  return `<figure${img ? '' : marker}>${img}${frame}${foot}</figure>`;
}
