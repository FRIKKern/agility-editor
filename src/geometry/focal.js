// Focal coordinates belong to one place in one frame (seam 1 rule 5).

/** @typedef {[number, number]} Focal */
/** @typedef {[number, number, number, number]} Crop */

/** @param {number | undefined} value */
function clampCoordinate(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0.5;
  return Math.max(0, Math.min(1, value));
}

/**
 * A focal point a frame can crop at: two finite numbers. Anything else (too short, a hole, NaN, Infinity, strings,
 * null) crops nothing, so it must not be copied either: a derived frame would crop where its source frame does not.
 * Each index is read, since every() skips the holes of a sparse array such as Array(2).
 * @param {unknown} focal
 * @returns {focal is Focal}
 */
export function isFocal(focal) {
  return Array.isArray(focal) && focal.length === 2 && Number.isFinite(focal[0]) && Number.isFinite(focal[1]);
}

/**
 * Clamp normalized image coordinates. Each missing or unreadable coordinate defaults to the center.
 * @param {Readonly<Focal> | null} [focal]
 * @returns {Focal}
 */
export function clampFocal(focal) {
  return [clampCoordinate(focal?.[0]), clampCoordinate(focal?.[1])];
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
 * Check a focal point against measured or computed crop bounds, including the edges.
 * @param {Readonly<Focal> | null | undefined} focal
 * @param {Readonly<Crop> | null | undefined} crop
 * @returns {boolean}
 */
export function focalInsideCrop(focal, crop) {
  if (!focal || !crop) return false;
  const [x, y] = focal;
  const [x0, y0, x1, y1] = crop;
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
