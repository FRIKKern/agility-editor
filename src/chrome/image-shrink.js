// Makes a chosen picture small enough to store in the page, in the author's own browser. It is drawn at most at twice
// the width an article shows it (904 px), so it is as sharp on a sharp screen. The page is also an email, and some mail
// programs show no WebP, so a photo becomes a JPEG and a see-through picture a PNG. Only a see-through one too large
// for that becomes WebP, and the panel says what it means. The browser turns the picture the right way as it opens
// it, and a drawn picture carries no place, camera or time.

import { pictureLikeness } from '../model/picture-likeness.js';

/** The most bytes an ordinary picture takes. Six are 960 KB as text in the page, which leaves
 * room for the article's words. */
export const PICTURE_BYTES = 120000;
// A page with less room left takes a picture this much smaller. Below the last one the loss would show.
const ROOMS = [PICTURE_BYTES, 96000, 72000];
// A photo less alike than this at PICTURE_BYTES shows what it lost, as thin leaves in mist do: it takes one of these
// instead. The two are compared small, where grain nobody misses evens out and lost detail does not. Of the real photos
// measured, that forest was 0.949, a harbour that still looks right 0.955 and a face 0.979.
const CLEAR = 0.952, COMPARED = 678, TALLEST = 2712, DETAILED_ROOMS = [240000, 200000, 160000];
const WIDTHS = [1808, 1600, 1356, 1200, 1085, 904];
// Under this quality a sky or a face shows blocks, and a narrower picture looks better than a coarser one.
const COARSEST = 0.35, FINEST = 0.92, TRIES = 6;
const LONGEST = 8000; // a side; WebP holds 16383
// A PNG up to this size may be a drawing or a screenshot: it is tried without any loss first.
const DRAWING_BYTES = 1500000;

/** @param {HTMLCanvasElement} canvas @param {string} type @param {number} [quality] @returns {Promise<Blob | null>} */
const encode = (canvas, type, quality) => new Promise((done) => {
  canvas.toBlob((blob) => done(blob && blob.type === type ? blob : null), type, quality);
});

/** @param {Document} doc @param {ImageBitmap} picture @param {number} width */
function drawAt(doc, picture, width) {
  const scale = Math.min(1, width / picture.width, LONGEST / Math.max(picture.width, picture.height));
  const canvas = doc.createElement('canvas'), context = canvas.getContext('2d');
  if (!context) return null;
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Gives a canvas's memory back at once. @param {HTMLCanvasElement | null | undefined} canvas */
function release(canvas) {
  if (canvas) canvas.width = canvas.height = 0;
}

/** @param {HTMLCanvasElement} canvas */
function seeThrough(canvas) {
  const { data } = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
    .getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

/** The finest encoding within `most` bytes, or null when even the coarsest is larger.
 * @param {HTMLCanvasElement} canvas @param {string} type @param {number} most */
async function finest(canvas, type, most) {
  let low = COARSEST, high = FINEST, best = await encode(canvas, type, low);
  if (!best || best.size > most) return null;
  if (type === 'image/png') return best; // it has no quality to choose
  for (let i = 0; i < TRIES; i++) {
    const quality = (low + high) / 2, blob = await encode(canvas, type, quality);
    if (blob && blob.size <= most) [best, low] = [blob, quality];
    else high = quality;
  }
  return best;
}

/** How alike the picture, as it was chosen, and its smaller file look. CLEAR was measured from the chosen picture: one
 * already made smaller gives higher numbers. @param {Window & typeof globalThis} win @param {ImageBitmap} picture
 * @param {Blob} blob */
async function alike(win, picture, blob) {
  const small = await win.createImageBitmap(blob);
  const scale = Math.min(1, COMPARED / picture.width, TALLEST / picture.height);
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const canvas = Object.assign(win.document.createElement('canvas'), { width, height });
  try {
    const context = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
    context.imageSmoothingQuality = 'high';
    const [one, two] = [picture, small].map((from) => {
      context.clearRect(0, 0, width, height);
      context.drawImage(from, 0, 0, width, height);
      return context.getImageData(0, 0, width, height).data;
    });
    return pictureLikeness(one, two, width, height);
  } finally {
    small.close();
    release(canvas);
  }
}

/** @typedef {{ blob: Blob, worse: boolean }} Smaller `worse`: the page had no room for it to look right */

/**
 * The picture as one smaller file that `fits`, or null when the page has no room for one that still looks right.
 * Rejects when the browser cannot open it.
 * @param {Window & typeof globalThis} win @param {Blob} file its type is its real kind
 * @param {(blob: Blob) => Promise<boolean>} fits
 * @param {AbortSignal} [given] aborts when the picture is given up: its memory goes back at once, and this rejects
 * @returns {Promise<Smaller | null>}
 */
export async function shrinkPicture(win, file, fits, given) {
  const picture = await win.createImageBitmap(file);
  /** @type {HTMLCanvasElement | null} */ let first = null;
  const letGo = () => {
    picture.close();
    release(first);
  };
  given?.addEventListener('abort', letGo, { once: true });
  try {
    given?.throwIfAborted();
    const full = first = drawAt(win.document, picture, WIDTHS[0]);
    if (!full) return null;
    const clear = file.type !== 'image/jpeg' && seeThrough(full);
    if (clear || (file.type === 'image/png' && file.size <= DRAWING_BYTES)) {
      const exact = await encode(full, 'image/png');
      if (exact && exact.size <= PICTURE_BYTES && await fits(exact)) return { blob: exact, worse: false };
    }
    // A browser that can't write WebP makes a see-through picture narrower, still as PNG.
    const type = !clear ? 'image/jpeg' : await encode(full, 'image/webp', COARSEST) ? 'image/webp' : 'image/png';
    /** The widest that is fine enough within `most` bytes. @param {number} most */
    const within = async (most) => {
      for (const width of WIDTHS) {
        if (width !== WIDTHS[0] && width >= full.width) continue;
        const canvas = width === WIDTHS[0] ? full : drawAt(win.document, picture, width);
        const blob = canvas && await finest(canvas, type, most);
        if (canvas !== full) release(canvas);
        if (blob) return blob;
      }
      return null;
    };
    const usual = await within(PICTURE_BYTES);
    const detailed = !clear && (!usual || await alike(win, picture, usual) < CLEAR);
    let tight = false;
    for (const most of detailed ? [...DETAILED_ROOMS, ...ROOMS] : ROOMS) {
      const blob = most === PICTURE_BYTES ? usual : await within(most);
      if (blob && await fits(blob)) {
        return { blob, worse: tight && !clear && await alike(win, picture, blob) < CLEAR };
      }
      tight = true;
    }
    return null;
  } finally {
    given?.removeEventListener('abort', letGo);
    letGo();
  }
}
