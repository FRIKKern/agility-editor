// How Web draws a figure, on the canvas (DOM) and on the live page (markup) side by side, so the two cannot drift
// and the canvas-vs-live pixel proof holds: the picture, or when there is no source an empty frame in the
// image slot named by its placeholder (`frameWords`), then the figure's own caption. When the page refuses a source
// (`safePageUrl`), only the canvas says so in that frame; `REFUSED_SLOT` marks it so the pixel proof can leave it out.
// A figure with no caption words draws no caption: never its id, which is not words a reader wrote. The picture fills
// its figure's width in the empty frame's 2:1 slot, cropped around the place's focal point (object-position).
import { figureCaption } from '../model/block-words.js';
import { figureSource, frameWords } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';

export const REFUSED = 'Image not shown: use a /path, a #fragment, an HTTP(S) link, or a base64 PNG, JPEG, GIF, '
  + 'WebP or AVIF data URL';
export const REFUSED_SLOT = 'agility-refused-image';
const FRAME_STYLE = 'box-sizing: border-box; padding: var(--agility-unit); text-align: center';
const IMAGE_STYLE = 'width: 100%; aspect-ratio: 2 / 1; object-fit: cover;';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

/** The canvas figure. @param {Document} doc @param {Block} block @param {Place | undefined} p */
export function buildFigure(doc, block, p) {
  const fig = doc.createElement('figure'), source = figureSource(block);
  const src = safePageUrl(source, true), refused = !src && Boolean(source);
  const words = refused ? REFUSED : frameWords(block);
  if (src) {
    const img = doc.createElement('img');
    img.src = src;
    img.alt = typeof block.alt === 'string' ? block.alt : '';
    img.setAttribute('style', IMAGE_STYLE);
    if (Array.isArray(p?.focal)) img.style.objectPosition = p.focal.map((v) => `${Math.round(v * 100)}%`).join(' ');
    fig.append(img);
  } else if (words) {
    const frame = doc.createElement('div');
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', words);
    frame.setAttribute('style', FRAME_STYLE);
    if (refused) frame.dataset.slot = REFUSED_SLOT;
    frame.textContent = words;
    fig.append(frame);
  }
  const caption = figureCaption(block);
  if (caption !== undefined) fig.append(Object.assign(doc.createElement('figcaption'), { textContent: caption }));
  return fig;
}

/**
 * The live page's figure, the same parts as markup. `src` is the picture's URL as the page may load it ('' when it
 * may not), `mark` the block's data attribute (on the picture, else on the figure), `escape` the page's escaper.
 * @param {Block} block @param {{ src: string, mark: string, escape: (text: unknown) => string }} opts
 */
export function figureHtml(block, { src, mark, escape }) {
  const words = frameWords(block);
  const img = src ? `<img ${mark} src="${escape(src)}" alt="${escape(block.alt ?? '')}" style="${IMAGE_STYLE}">` : '';
  const frame = words ? `<div role="img" aria-label="${escape(words)}" style="${FRAME_STYLE}">`
    + `${escape(words)}</div>` : '';
  const caption = figureCaption(block);
  const foot = caption === undefined ? '' : `<figcaption>${escape(caption)}</figcaption>`;
  return `<figure${img ? '' : ` ${mark}`}>${img}${frame}${foot}</figure>`;
}
