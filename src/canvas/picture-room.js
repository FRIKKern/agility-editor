// The canvas is drawn anew after each step, and a picture may have to be fetched again before the browser knows its
// shape. Without one it has no height until then: the page gets shorter for a moment, the browser scrolls up to fit,
// and what the author was working in below the canvas is gone from the window. So a picture drawn before keeps the
// room it had. `auto` leaves the shape to the picture itself once it is there.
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

/** The style that keeps room for the picture at `src` while it loads again, or '' the first time. A picture that
 * failed keeps the room of the frame that says so.
 * @param {HTMLImageElement} img @param {string} src */
export function roomFor(img, src) {
  const doc = img.ownerDocument, key = keyOf(src);
  img.addEventListener('load', () => {
    if (img.naturalWidth && img.naturalHeight) remember(doc, key, `${img.naturalWidth} / ${img.naturalHeight}`);
  });
  img.addEventListener('error', () => remember(doc, key, '2 / 1'));
  const shape = /** @type {Seen | undefined} */ (apply(weakGet, seen, [doc]))?.shapes[key];
  return shape ? ` aspect-ratio: auto ${shape};` : '';
}
