// The canvas is drawn anew after each step, and a picture may have to be fetched again before the browser knows its
// shape. Without one it has no height until then: the page gets shorter for a moment, the browser scrolls up to fit,
// and what the author was working in below the canvas is gone from the window. So a picture drawn before keeps the
// room it had. `auto` leaves the shape to the picture itself once it is there.
import { saved } from './grid-read.js';

const { apply, weakGet, weakSet } = saved;
const seen = saved.newWeakMap();

/** The style that keeps room for the picture at `src` while it loads again, or '' the first time. A picture that
 * failed keeps the room of the frame that says so.
 * @param {HTMLImageElement} img @param {string} src */
export function roomFor(img, src) {
  const doc = img.ownerDocument;
  /** @type {Record<string, string> | undefined} */ let shapes = apply(weakGet, seen, [doc]);
  if (!shapes) {
    shapes = /** @type {Record<string, string>} */ (/** @type {unknown} */ ({ __proto__: null }));
    apply(weakSet, seen, [doc, shapes]);
  }
  const known = shapes;
  img.addEventListener('load', () => {
    if (img.naturalWidth && img.naturalHeight) known[src] = `${img.naturalWidth} / ${img.naturalHeight}`;
  });
  img.addEventListener('error', () => { known[src] = '2 / 1'; });
  return known[src] ? ` aspect-ratio: auto ${known[src]};` : '';
}
