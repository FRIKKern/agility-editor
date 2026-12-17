// Focal coordinates belong to one place in one frame (seam 1 rule 5). A stored focal or crop is read as own data, once:
// no accessor or valueOf runs, no prototype supplies a coordinate, and a proxy trap never throws.
import { isList, ownData, ownLength } from '../model/own-data.js';

/** @typedef {[number, number]} Focal */
/** @typedef {[number, number, number, number]} Crop */

/**
 * The first n own data values of a list below its own length (length is -1 for a value that is no list), or of any
 * other object by index. A hole, an accessor, a prototype or a trap supplies none: undefined in its place.
 * @param {unknown} value
 * @param {number} n
 * @returns {{ length: number, items: unknown[] }}
 */
function ownTuple(value, n) {
  const length = isList(value) ? ownLength(value) : -1, data = ownData(value) ?? ownData(0);
  return { length, items: Array.from({ length: n }, (_, i) => (length < 0 || i < length ? data[i] : undefined)) };
}

/** A list of n own numbers, else null. @param {unknown} value @param {number} n @returns {number[] | null} */
function ownNumbers(value, n) {
  const { length, items } = ownTuple(value, n);
  return length >= 0 && items.every((item) => typeof item === 'number') ? /** @type {number[]} */ (items) : null;
}

/** @param {unknown} value */
function clampCoordinate(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/**
 * A focal point a frame can crop at: two finite numbers. Anything else (too short, a hole, NaN, Infinity, strings,
 * null) crops nothing, so it must not be copied either: a derived frame would crop where its source frame does not.
 * Each own index is read once, so a hole (even with Array.prototype planted), an accessor or a revoked proxy is none.
 * @param {unknown} focal
 * @returns {focal is Focal}
 */
export function isFocal(focal) {
  const { length, items } = ownTuple(focal, 2);
  return length === 2 && Number.isFinite(items[0]) && Number.isFinite(items[1]);
}

/**
 * Clamp normalized image coordinates. Each missing or unreadable coordinate defaults to the center.
 * @param {Readonly<Focal> | null} [focal]
 * @returns {Focal}
 */
export function clampFocal(focal) {
  const { items } = ownTuple(focal, 2);
  return [clampCoordinate(items[0]), clampCoordinate(items[1])];
}

/**
 * CSS object-position for a cover image. Each percentage aligns the same point on the image and the frame, so the
 * point is inside the crop at any image and box size (computeCoverCrop).
 * @param {Readonly<Focal> | null} [focal]
 * @returns {string}
 */
export function focalObjectPosition(focal) {
  return clampFocal(focal).map((value) => `${percent(value)}%`).join(' ');
}

/**
 * A coordinate as a percentage to 15 digits, without binary noise: 0.57 is 57%, not 56.99999999999999%, as the
 * place inspector shows it. The digits dropped are a millionth of a millionth, far below a layout pixel.
 * @param {number} value
 */
const percent = (value) => Number((value * 100).toPrecision(15));

/** @param {number} size */
const positiveSize = (size) => Number.isFinite(size) && size > 0;

/**
 * Visible image bounds [x0, y0, x1, y1], normalized to the natural image, for cover with focalObjectPosition.
 * Returns null if the image or frame has no positive finite size.
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @param {number} boxWidth
 * @param {number} boxHeight
 * @param {Readonly<Focal> | null} [focal]
 * @returns {Crop | null}
 */
export function computeCoverCrop(naturalWidth, naturalHeight, boxWidth, boxHeight, focal) {
  if (![naturalWidth, naturalHeight, boxWidth, boxHeight].every(positiveSize)) return null;

  const numerator = boxWidth * naturalHeight;
  const denominator = boxHeight * naturalWidth;
  const minNormal = 2 ** -1022;
  let visibleWidth, visibleHeight;
  if (Math.min(numerator, denominator) >= minNormal && Number.isFinite(Math.max(numerator, denominator))) {
    visibleWidth = Math.min(1, numerator / denominator);
    visibleHeight = Math.min(1, denominator / numerator);
  } else {
    // Take the ratio in log space when the products overflow or lose precision near zero.
    const logRatio = (Math.log2(boxWidth) - Math.log2(naturalWidth))
      - (Math.log2(boxHeight) - Math.log2(naturalHeight));
    visibleWidth = 2 ** Math.min(0, logRatio);
    visibleHeight = 2 ** Math.min(0, -logRatio);
  }
  const [x, y] = clampFocal(focal);

  // Split the visible span around the focal point to keep it inside both bounds, even at subpixel spans.
  return [x * (1 - visibleWidth), y * (1 - visibleHeight), x + (1 - x) * visibleWidth, y + (1 - y) * visibleHeight];
}

/**
 * Check a focal point against measured or computed crop bounds, including the edges. Each must be a list of own
 * numbers; anything else holds nothing.
 * @param {Readonly<Focal> | null | undefined} focal
 * @param {Readonly<Crop> | null | undefined} crop
 * @returns {boolean}
 */
export function focalInsideCrop(focal, crop) {
  const point = ownNumbers(focal, 2), bounds = ownNumbers(crop, 4);
  if (!point || !bounds) return false;
  const x = point[0], y = point[1], x0 = bounds[0], y0 = bounds[1], x1 = bounds[2], y1 = bounds[3];
  return 0 <= x0 && x0 <= x && x <= x1 && x1 <= 1 && 0 <= y0 && y0 <= y && y <= y1 && y1 <= 1;
}

/**
 * Move the focal point by a signed delta in rendered frame pixels. An unusable size or delta leaves its axis alone.
 * @param {Readonly<Focal> | null | undefined} focal
 * @param {number} dx
 * @param {number} dy
 * @param {number} boxWidth
 * @param {number} boxHeight
 * @returns {Focal}
 */
export function nudgeFocalByDelta(focal, dx, dy, boxWidth, boxHeight) {
  const [x, y] = clampFocal(focal);
  const moveX = positiveSize(boxWidth) && Number.isFinite(dx) ? dx / boxWidth : 0;
  const moveY = positiveSize(boxHeight) && Number.isFinite(dy) ? dy / boxHeight : 0;
  return clampFocal([x + moveX, y + moveY]);
}
