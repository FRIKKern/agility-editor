// The canvas is drawn anew after each step. Now and then the browser then loads a picture again before it knows its
// shape. Without one it has no height until then: the page gets shorter for a moment, the browser scrolls up to fit,
// and what the author was working in below the canvas is gone from the window. So a picture drawn before keeps the
// room it had until it is there again.
import { saved } from './grid-read.js';

const { apply, weakGet, weakSet } = saved, slice = String.prototype.slice;
/** How many pictures are remembered for a page. One more, and it starts over. */
export const MOST = 200;
/** A picture kept in the page is its own address, megabytes long. Longer than this, its length and end stand for it. */
const LONG = 512, END = 64;

/** @typedef {{ count: number, shapes: Record<string, string> }} Seen */
const seen = saved.newWeakMap();
const empty = () => /** @type {Seen} */ (/** @type {unknown} */ (
  { __proto__: null, count: 0, shapes: { __proto__: null } }));

/** @param {string} src */
const keyOf = (src) => src.length > LONG ? `${src.length} ${apply(slice, src, [-END])}` : src;

/** @param {Document} doc @param {string} key @param {string} shape */
function remember(doc, key, shape) {
  /** @type {Seen} */ let table = apply(weakGet, seen, [doc]);
  const known = table?.shapes[key] !== undefined;
  if (!table || (!known && table.count >= MOST)) apply(weakSet, seen, [doc, table = empty()]);
  if (!known) table.count += 1;
  table.shapes[key] = shape;
}

/** Keeps the room of each picture on the editor's own canvas, just drawn, until it is there or has failed. A crop, a
 * shape lock or a stored size keeps it already. Only the editor asks for this: what Check page and a reader's page
 * draw is compared, and stays as it is. A picture that failed keeps the room of the frame that says so.
 * @param {HTMLElement} canvas */
export function keepRoom(canvas) {
  const doc = canvas.ownerDocument;
  for (const img of /** @type {NodeListOf<HTMLImageElement>} */ (canvas.querySelectorAll('[src]'))) {
    if (img.localName !== 'img' || img.hasAttribute('width')) continue;
    if (img.getAttribute('style')?.includes('aspect-ratio')) continue;
    const key = keyOf(img.getAttribute('src') ?? '');
    const known = /** @type {Seen | undefined} */ (apply(weakGet, seen, [doc]))?.shapes[key];
    const learn = () => {
      if (img.naturalWidth && img.naturalHeight) remember(doc, key, `${img.naturalWidth} / ${img.naturalHeight}`);
    };
    if (img.complete && img.naturalWidth) {
      learn();
      continue;
    }
    if (known) img.style.setProperty('aspect-ratio', `auto ${known}`);
    img.addEventListener('load', () => {
      img.style.removeProperty('aspect-ratio');
      learn();
    }, { once: true });
    img.addEventListener('error', () => {
      img.style.removeProperty('aspect-ratio');
      remember(doc, key, '2 / 1');
    }, { once: true });
  }
}
