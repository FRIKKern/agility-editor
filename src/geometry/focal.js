// Focal coordinates belong to one place in one frame (seam 1 rule 5). A stored focal or crop is read as own data, once:
// no accessor or valueOf runs, no prototype supplies a coordinate, and a proxy trap never throws.

/** @typedef {[number, number]} Focal */
/** @typedef {[number, number, number, number]} Crop */

// A descriptor trap can replace built-ins even on the way to the fallback.
const { from, isArray } = Array, { hasOwn } = Object, { apply, getOwnPropertyDescriptor: describe } = Reflect;
const { isSafeInteger, isFinite: finite, isNaN: isNaNNumber } = Number, { min, max, log2 } = Math;
const toPrecision = Number.prototype.toPrecision;

/** @param {number} n @returns {unknown[]} */
function emptyItems(n) {
  const source = { __proto__: null, length: n };
  return from(source, () => undefined);
}

/** An own data property's value, read once, or undefined: no accessor runs, and a key that must be enumerable and is
 * not has none. @param {object} value @param {string} key @param {boolean} enumerable */
function ownValue(value, key, enumerable) {
  const entry = describe(value, key);
  return entry && hasOwn(entry, 'value') && (entry.enumerable || !enumerable) ? entry.value : undefined;
}

/**
 * The first n own data values of a list below its own length, or of any other object by index; length is -1 for a
 * value that is no list. Each key is read once. A hole, an accessor, a prototype or a trap supplies none: undefined in
 * its place. A list whose length is not an integer from 0 to 2^32 - 1, or a trap that throws, supplies nothing.
 * @param {unknown} value
 * @param {number} n
 * @returns {{ length: number, items: unknown[] }}
 */
function ownTuple(value, n) {
  const items = emptyItems(n);
  if (value === null || typeof value !== 'object') return { length: -1, items };
  try {
    const list = isArray(value), length = list ? ownValue(value, 'length', false) : -1;
    if (!list) {
      for (let i = 0; i < n; i++) items[i] = ownValue(value, `${i}`, true);
      return { length: -1, items };
    }
    if (typeof length !== 'number' || !isSafeInteger(length) || length < 0 || length > 0xffffffff) {
      return { length: -1, items };
    }
    for (let i = 0; i < min(n, length); i++) items[i] = ownValue(value, `${i}`, true);
    return { length, items };
  } catch {
    return { length: -1, items: emptyItems(n) };
  }
}

/** A list of n own numbers, else null. @param {unknown} value @param {number} n @returns {number[] | null} */
function ownNumbers(value, n) {
  const { length, items } = ownTuple(value, n);
  if (length < 0) return null;
  for (let i = 0; i < n; i++) if (typeof items[i] !== 'number') return null;
  return /** @type {number[]} */ (items);
}

/** @param {unknown} value */
function clampCoordinate(value) {
  if (typeof value !== 'number' || isNaNNumber(value)) return 0.5;
  return max(0, min(1, value));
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
  return length === 2 && finite(items[0]) && finite(items[1]);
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
  const point = clampFocal(focal);
  return `${percent(point[0])}% ${percent(point[1])}%`;
}

/**
 * A coordinate as a percentage to 15 digits, without binary noise: 0.57 is 57%, not 56.99999999999999%, as the
 * place inspector shows it. The digits dropped are a millionth of a millionth, far below a layout pixel.
 * @param {number} value
 */
const percent = (value) => +apply(toPrecision, value * 100, [15]);

/** @param {number} size */
const positiveSize = (size) => finite(size) && size > 0;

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
  if (!positiveSize(naturalWidth) || !positiveSize(naturalHeight) ||
    !positiveSize(boxWidth) || !positiveSize(boxHeight)) return null;

  const numerator = boxWidth * naturalHeight;
  const denominator = boxHeight * naturalWidth;
  const minNormal = 2 ** -1022;
  let visibleWidth, visibleHeight;
  if (min(numerator, denominator) >= minNormal && finite(max(numerator, denominator))) {
    visibleWidth = min(1, numerator / denominator);
    visibleHeight = min(1, denominator / numerator);
  } else {
    // Take the ratio in log space when the products overflow or lose precision near zero.
    const logRatio = (log2(boxWidth) - log2(naturalWidth))
      - (log2(boxHeight) - log2(naturalHeight));
    visibleWidth = 2 ** min(0, logRatio);
    visibleHeight = 2 ** min(0, -logRatio);
  }
  const { 0: x, 1: y } = clampFocal(focal);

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
  const { 0: x, 1: y } = clampFocal(focal);
  const moveX = positiveSize(boxWidth) && finite(dx) ? dx / boxWidth : 0;
  const moveY = positiveSize(boxHeight) && finite(dy) ? dy / boxHeight : 0;
  return clampFocal([x + moveX, y + moveY]);
}
