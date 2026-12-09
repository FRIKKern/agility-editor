// How Web draws a figure, on the canvas (DOM) and on the live page (markup) side by side, so the two cannot drift
// and the canvas-vs-live pixel proof holds: the picture, or for a bound figure with no picture an empty frame in the
// image slot named by its placeholder (`frameWords`), then the figure's own caption. When the page refuses a source
// (`safePageUrl`), only the canvas says so in that frame; `REFUSED_SLOT` marks it so the pixel proof can leave it out.
import { frameWords } from '../model/bound-display.js';
import { safePageUrl } from '../model/page-url.js';

export const REFUSED = 'Image not shown: use a /path, a #fragment, an HTTP(S) link, or a base64 PNG, JPEG, GIF, '
  + 'WebP or AVIF data URL';
export const REFUSED_SLOT = 'agility-refused-image';
const FRAME_STYLE = 'box-sizing: border-box; padding: var(--agility-unit); text-align: center';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

/**
 * The canvas figure. `label` is its caption when it has neither caption nor text.
 * @param {Document} doc @param {Block} block @param {Place | undefined} p @param {string} label
 */
export function buildFigure(doc, block, p, label) {
  const fig = doc.createElement('figure'), src = safePageUrl(block.src, true);
  const refused = !src && typeof block.src === 'string' && !!block.src.trim();
  const words = refused ? REFUSED : frameWords(block);
  if (src) {
    const img = doc.createElement('img');
    img.src = src;
    img.alt = typeof block.alt === 'string' ? block.alt : '';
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
  const cap = doc.createElement('figcaption');
  cap.textContent = String(block.caption ?? block.text ?? label);
  fig.append(cap);
  return fig;
}

/**
 * The live page's figure, the same parts as markup. `src` is the picture's URL as the page may load it ('' when it
 * may not), `mark` the block's data attribute (on the picture, else on the figure), `escape` the page's escaper.
 * @param {Block} block @param {{ src: string, mark: string, escape: (text: unknown) => string, label: string }} opts
 */
export function figureHtml(block, { src, mark, escape, label }) {
  const words = frameWords(block);
  const img = src ? `<img ${mark} src="${escape(src)}" alt="${escape(block.alt ?? '')}">` : '';
  const frame = words ? `<div role="img" aria-label="${escape(words)}" style="${FRAME_STYLE}">`
    + `${escape(words)}</div>` : '';
  return `<figure${img ? '' : ` ${mark}`}>${img}${frame}<figcaption>` +
    `${escape(block.caption ?? block.text ?? label)}</figcaption></figure>`;
}
