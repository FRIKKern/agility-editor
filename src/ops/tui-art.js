// A figure as Terminal art. Input, budget, raster and band are read as own data, each (object, key) once per call:
// no getter, iterator or prototype gives a value, a wrong type is no value before any arithmetic, and a throwing or
// revoked proxy reads as none. A list holds at most 65535 entries and a raster read stops past STEPS, so shared rows
// cannot multiply the work. Built-ins are taken at load, so replacing them later changes no line.
const { getOwnPropertyDescriptor: describe, defineProperty: define, hasOwn } = Object;
const { isFinite, isInteger, isSafeInteger } = Number, isArray = Array.isArray, fromCharCode = String.fromCharCode;
const { floor, min: least, max: most, round } = Math;
const apply = Reflect.apply, SavedMap = Map, { get: mapGet, set: mapSet, has: mapHas } = Map.prototype;

/** @typedef {readonly [number, number, number]} Pixel */
/** @typedef {readonly (readonly Pixel[])[]} Raster */
/** @typedef {readonly [number, number, number, number]} Bounds */
/** @typedef {{ alt?: string | null, caption?: unknown }} MediaFallback */
/** @typedef {'truecolor' | 'braille' | 'mono'} Mode */
/** @typedef {'dimensions' | 'raster' | 'focal-band' | 'contrast' | 'mode'} CardReason */
/** @typedef {{ pixel: Pixel, light: number }} Sample */
/** @typedef {(value: unknown, key: PropertyKey, enumerable?: boolean) => any} Read */

const MIN_COLS = 4;
const MIN_ROWS = 2;
const MIN_CONTRAST = 3;
// The longest list a raster or a row may be, and the most rows, pixels and channels one call reads.
const LIST_MAX = 65535;
const STEPS = 1 << 22;
const CSI = fromCharCode(27) + '[';
const DOTS = [[1, 8], [2, 16], [4, 32], [64, 128]];
const LINEAR = Array.from({ length: 256 }, (_, channel) => {
  const level = channel / 255;
  return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
});

/** Puts data at `key`; no setter runs. @param {object} target @param {PropertyKey} key @param {unknown} value */
const put = (target, key, value) => define(target, key,
  /** @type {PropertyDescriptor} */ ({ __proto__: null, value, writable: true, enumerable: true, configurable: true }));

/** Own data at `key` of an object, else undefined. @param {object} value @param {PropertyKey} key @returns {any} */
function own(value, key, enumerable = true) {
  try {
    const entry = describe(value, key);
    return entry !== undefined && hasOwn(entry, 'value') && (!enumerable || entry.enumerable === true)
      ? entry.value : undefined;
  } catch {
    return undefined;
  }
}

/** A reader for one call: each (object, key) is described once, so a shared object answers the same each time.
 * @returns {Read} */
function reader() {
  const seen = new SavedMap();
  return (value, key, enumerable = true) => {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return undefined;
    let keys = apply(mapGet, seen, [value]);
    if (keys === undefined) apply(mapSet, seen, [value, (keys = new SavedMap())]);
    if (!apply(mapHas, keys, [key])) apply(mapSet, keys, [key, own(value, key, enumerable)]);
    return apply(mapGet, keys, [key]);
  };
}

/** A list's own length from 0 to LIST_MAX, else -1. @param {unknown} list @param {Read} read */
function lengthOf(list, read) {
  try {
    const length = isArray(list) ? read(list, 'length', false) : -1;
    return isSafeInteger(length) && length >= 0 && length <= LIST_MAX ? length : -1;
  } catch {
    return -1;
  }
}

/** The raster copied as own rows of own pixels, a shared pixel copied once, or null when any row or pixel is not
 * whole or the read runs past STEPS. @param {unknown} pixels @param {Read} read @returns {Pixel[][] | null} */
function readRaster(pixels, read) {
  const height = lengthOf(pixels, read);
  if (height < 1) return null;
  const width = lengthOf(read(pixels, 0), read);
  if (width < 1) return null;
  /** @type {Map<unknown, Pixel | null>} */ const copies = new SavedMap();
  /** @type {Pixel[][]} */ const rows = [];
  let steps = 0;
  for (let y = 0; y < height; y++) {
    if (++steps > STEPS) return null;
    const row = read(pixels, y);
    if (lengthOf(row, read) !== width) return null;
    /** @type {Pixel[]} */ const copy = [];
    for (let x = 0; x < width; x++) {
      if ((steps += 4) > STEPS) return null;
      const pixel = read(row, x);
      let kept = apply(mapGet, copies, [pixel]);
      if (kept === undefined) {
        kept = null;
        if (lengthOf(pixel, read) === 3) {
          const r = read(pixel, 0), g = read(pixel, 1), b = read(pixel, 2);
          if (channel(r) && channel(g) && channel(b)) kept = /** @type {Pixel} */ ([r, g, b]);
        }
        apply(mapSet, copies, [pixel, kept]);
      }
      if (kept === null) return null;
      put(copy, x, kept);
    }
    put(rows, y, copy);
  }
  return rows;
}

/** @param {unknown} value @returns {value is number} */
const channel = (value) => typeof value === 'number' && isInteger(value) && value >= 0 && value <= 255;

/** The band's four edges, or null. @param {unknown} band @param {Read} read @returns {Bounds | null} */
function readBand(band, read) {
  if (lengthOf(band, read) !== 4) return null;
  const left = read(band, 0), top = read(band, 1), right = read(band, 2), bottom = read(band, 3);
  if (!edge(left) || !edge(top) || !edge(right) || !edge(bottom)) return null;
  return left < right && top < bottom ? [left, top, right, bottom] : null;
}

/** @param {unknown} value @returns {value is number} */
const edge = (value) => typeof value === 'number' && isFinite(value) && value >= 0 && value <= 1;

/** Average each source pixel by its overlap with the sample box.
 * @param {Pixel[][]} pixels @param {number} left @param {number} top @param {number} right @param {number} bottom
 * @returns {Sample}
 */
function sample(pixels, left, top, right, bottom) {
  let r = 0, g = 0, b = 0;
  for (let y = floor(top); y < bottom; y++) {
    const height = least(y + 1, bottom) - most(y, top);
    for (let x = floor(left); x < right; x++) {
      const area = height * (least(x + 1, right) - most(x, left));
      const pixel = pixels[y][x];
      r += area * pixel[0];
      g += area * pixel[1];
      b += area * pixel[2];
    }
  }
  const area = (right - left) * (bottom - top);
  /** @type {Pixel} */
  const pixel = [round(r / area), round(g / area), round(b / area)];
  const light = 0.2126 * LINEAR[pixel[0]] + 0.7152 * LINEAR[pixel[1]] + 0.0722 * LINEAR[pixel[2]];
  return { pixel, light };
}

/** @param {Pixel[][]} pixels @param {Bounds} bounds @param {number} cols @param {number} rows */
function sampleGrid(pixels, bounds, cols, rows) {
  const left = bounds[0], top = bounds[1], right = bounds[2], bottom = bounds[3];
  const x = (/** @type {number} */ index) => left + (right - left) * (index / cols);
  const y = (/** @type {number} */ index) => top + (bottom - top) * (index / rows);
  let low = 1, high = 0;
  /** @type {Sample[][]} */ const grid = [];
  for (let row = 0; row < rows; row++) {
    const start = y(row);
    const end = row + 1 === rows ? bottom : y(row + 1);
    /** @type {Sample[]} */ const line = [];
    for (let col = 0; col < cols; col++) {
      const cell = sample(pixels, x(col), start, col + 1 === cols ? right : x(col + 1), end);
      low = least(low, cell.light);
      high = most(high, cell.light);
      put(line, col, cell);
    }
    put(grid, row, line);
  }
  return { grid, low, high };
}

/** @param {Pixel} pixel */
const triple = (pixel) => pixel[0] + ';' + pixel[1] + ';' + pixel[2];

/** Use the polarity that changes fewer palette entries. Reset both entries at the end of each row. */
function halfBlocks(/** @type {Sample[]} */ top, /** @type {Sample[]} */ bottom) {
  let line = '', fg, bg;
  for (let col = 0; col < top.length; col++) {
    const upper = triple(top[col].pixel);
    const lower = triple(bottom[col].pixel);
    const upChanges = (fg !== upper ? 1 : 0) + (bg !== lower ? 1 : 0);
    const downChanges = (fg !== lower ? 1 : 0) + (bg !== upper ? 1 : 0);
    const invert = downChanges < upChanges;
    const nextFg = invert ? lower : upper, nextBg = invert ? upper : lower;
    let params = '';
    if (fg !== nextFg) params = '38;2;' + nextFg;
    if (bg !== nextBg) params += (params ? ';' : '') + '48;2;' + nextBg;
    if (params) line += CSI + params + 'm';
    line += invert ? '▄' : '▀';
    fg = nextFg;
    bg = nextBg;
  }
  return line + CSI + '39;49m';
}

/** @param {Sample[][]} grid @param {number} threshold @param {number} row @param {number} cols */
function brailleRow(grid, threshold, row, cols) {
  let line = '';
  for (let col = 0; col < cols; col++) {
    let dots = 0;
    for (let dy = 0; dy < 4; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        if (grid[row * 4 + dy][col * 2 + dx].light >= threshold) dots |= DOTS[dy][dx];
      }
    }
    line += dots ? fromCharCode(10240 + dots) : ' ';
  }
  return line;
}

/** @param {Sample[]} cells @param {number} threshold */
function monoRow(cells, threshold) {
  let line = '';
  for (let col = 0; col < cells.length; col++) line += cells[col].light >= threshold ? '#' : ' ';
  return line;
}

/**
 * Fit square source pixels into cells twice as tall as they are wide. An optional normalized focal band
 * [left, top, right, bottom] selects a region before fitting. Budgets count cells and may leave spare room.
 * Pass a terminal capability as the mode. Half-blocks use 1 by 2 samples, Braille 2 by 4, and ASCII 1 by 1.
 * Require at least 4 by 2 cells and a 3:1 luminance contrast ratio in the chosen mode after resampling.
 * The Stage 1 media fallback travels with either result. A card result delegates text layout to Stage 1.
 * @template {MediaFallback} Card
 * @param {{ pixels?: Raster | null, focalBand?: Bounds | null, fallback: Card }} input
 * @param {{ cols: number, rows: number, mode?: Mode }} budget
 */
export function renderTuiArt(input, budget) {
  const read = reader();
  /** @type {Card} */ const fallback = read(input, 'fallback');
  const card = (/** @type {CardReason} */ reason) => ({ kind: /** @type {const} */ ('card'), reason, fallback });
  const cols = read(budget, 'cols'), rows = read(budget, 'rows'), given = read(budget, 'mode');
  if (!isSafeInteger(cols) || !isSafeInteger(rows) || cols < MIN_COLS || rows < MIN_ROWS) {
    return card('dimensions');
  }
  /** @type {Mode} */ const mode = given === undefined ? 'truecolor' : given;
  if (mode !== 'truecolor' && mode !== 'braille' && mode !== 'mono') return card('mode');
  const pixels = readRaster(read(input, 'pixels'), read);
  if (pixels === null) return card('raster');
  const width = pixels[0].length, height = pixels.length;
  /** @type {Bounds} */
  let bounds = [0, 0, width, height];
  const focalBand = read(input, 'focalBand');
  if (focalBand !== null && focalBand !== undefined) {
    const band = readBand(focalBand, read);
    if (band === null) return card('focal-band');
    bounds = [band[0] * width, band[1] * height, band[2] * width, band[3] * height];
  }
  const bandWidth = bounds[2] - bounds[0], bandHeight = bounds[3] - bounds[1];
  if (bandWidth < MIN_COLS || bandHeight < 2 * MIN_ROWS
    || bandWidth * (2 * rows) < bandHeight * MIN_COLS || bandHeight * cols < bandWidth * (2 * MIN_ROWS)) {
    return card('dimensions');
  }
  const scale = least(1, cols / bandWidth, 2 * rows / bandHeight);
  const artCols = round(bandWidth * scale), artRows = round(bandHeight * scale / 2);
  const samplesAcross = mode === 'braille' ? 2 : 1;
  const samplesDown = mode === 'truecolor' ? 2 : mode === 'braille' ? 4 : 1;
  const { grid, low, high } = sampleGrid(pixels, bounds, artCols * samplesAcross, artRows * samplesDown);
  if ((high + 0.05) / (low + 0.05) < MIN_CONTRAST) return card('contrast');

  const threshold = (low + high) / 2;
  /** @type {string[]} */ const lines = [];
  for (let row = 0; row < artRows; row++) {
    put(lines, row, mode === 'truecolor' ? halfBlocks(grid[row * 2], grid[row * 2 + 1])
      : mode === 'braille' ? brailleRow(grid, threshold, row, artCols) : monoRow(grid[row], threshold));
  }
  return { kind: /** @type {const} */ ('art'), mode, cols: artCols, rows: artRows, lines, fallback };
}
