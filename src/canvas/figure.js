// How Web draws a figure, on the canvas (DOM) and on the live page (markup) side by side, so the two cannot drift
// and the canvas-vs-live pixel proof holds: the picture, or for a bound figure with no picture an empty frame in the
// image slot named by its placeholder (`frameWords`), then the figure's own caption.
import { frameWords } from '../model/bound-display.js';

/** @typedef {import('../model/types.js').Block} Block */
/** @typedef {import('../model/types.js').Place} Place */

/**
 * The canvas figure. `label` is its caption when it has neither caption nor text.
 * @param {Document} doc @param {Block} block @param {Place | undefined} p @param {string} label
 */
export function buildFigure(doc, block, p, label) {
  const fig = doc.createElement('figure'), words = frameWords(block);
  if (typeof block.src === 'string' && block.src) {
    const img = doc.createElement('img');
    img.src = block.src;
    img.alt = typeof block.alt === 'string' ? block.alt : '';
    if (Array.isArray(p?.focal) && p.focal.length === 2) {
      img.style.objectPosition = `${Math.round(p.focal[0] * 100)}% ${Math.round(p.focal[1] * 100)}%`;
    }
    fig.append(img);
  } else if (words) {
    const frame = doc.createElement('div');
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', words);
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
  const frame = words ? `<div role="img" aria-label="${escape(words)}">${escape(words)}</div>` : '';
  return `<figure${img ? '' : ` ${mark}`}>${img}${frame}<figcaption>` +
    `${escape(block.caption ?? block.text ?? label)}</figcaption></figure>`;
}
