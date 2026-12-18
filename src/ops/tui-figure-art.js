// A figure drawn in the Terminal preview: renderTuiArt's truecolor half-blocks read back into what a frame row holds
// (one "▀" per cell, so the frame stays plain text a check can read) and what each cell paints (its upper and lower
// colour). A wide terminal draws the figure; a narrow one keeps its `[image: alt]` stand-in (tui-rows.js).
// Every built-in is saved when the module loads, so a page that replaces one later changes nothing here. Pixels are
// read as own data: a getter never runs, a hole or a prototype's index is no pixel, and a proxy whose trap throws is
// refused with a TypeError of this module's own, never the trap's.
import { safePageUrl } from '../model/page-url.js';
import { renderTuiArt } from './tui-art.js';

const apply = Reflect.apply, construct = Reflect.construct;
const defineProperty = Reflect.defineProperty, describe = Reflect.getOwnPropertyDescriptor;
const hasOwn = Object.hasOwn, isArray = Array.isArray, isSafeInteger = Number.isSafeInteger;
const SavedNumber = Number, SavedTypeError = TypeError;
const exec = RegExp.prototype.exec, indexOf = String.prototype.indexOf, slice = String.prototype.slice;
const repeat = String.prototype.repeat;
const MAX_LENGTH = 2 ** 32 - 1;
/** Stands for a key that holds no own data value. */
const NONE = { __proto__: null };

/** @typedef {import('./tui-art.js').Raster} Raster */
/** @typedef {import('./tui-art.js').Pixel} Pixel */
/** @typedef {{ rows: string[], cells: [Pixel, Pixel][][] }} FigureArt */

/** The narrowest Terminal width (in columns) that draws a figure as art. */
export const ART_COLS = 100;
/** The tallest a figure draws, in rows: room for its caption and the panes around it in a 24-line view. */
export const ART_ROWS = 8;
export const ART_CELL = '▀';
const ESC = '\x1b';
const ART_SOURCE = /^(?:data:|\/(?!\/))/i;

/** A fresh TypeError from the saved constructor. @param {string} message @returns {never} */
function refuse(message) {
  throw construct(SavedTypeError, [message]);
}

/** Sets `list[at]` as an own data element, so no setter on Array.prototype runs.
 * @param {unknown[]} list @param {number} at @param {unknown} value */
function place(list, at, value) {
  const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true };
  apply(defineProperty, undefined, [list, at, entry]);
}

/** The own data value at `key`, or NONE for an accessor or a missing key; a getter never runs.
 * @param {object} target @param {PropertyKey} key */
function ownData(target, key) {
  const found = apply(describe, undefined, [target, key]);
  return found !== undefined && apply(hasOwn, undefined, [found, 'value']) ? found.value : NONE;
}

/** An array's own length, or -1 when `value` is not an array or its length is not a safe one. @param {unknown} value */
function lengthOf(value) {
  if (!apply(isArray, undefined, [value])) return -1;
  const length = ownData(/** @type {object} */ (value), 'length');
  return typeof length === 'number' && apply(isSafeInteger, undefined, [length]) && length >= 0
    && length <= MAX_LENGTH ? length : -1;
}

/** A fresh copy of `pixels` as rows of [r, g, b] numbers, or null when it is not one as own data.
 * @param {unknown} pixels @returns {Raster | null} */
function readRaster(pixels) {
  const height = lengthOf(pixels);
  // No rows, or a row of no pixels, is no raster: renderTuiArt is never handed an empty one to index.
  if (height <= 0) return null;
  /** @type {Pixel[][]} */ const raster = [];
  for (let y = 0; y < height; y++) {
    const row = ownData(/** @type {object} */ (pixels), y), width = lengthOf(row);
    if (width <= 0) return null;
    /** @type {Pixel[]} */ const copy = [];
    for (let x = 0; x < width; x++) {
      const pixel = ownData(/** @type {object} */ (row), x);
      if (lengthOf(pixel) !== 3) return null;
      /** @type {number[]} */ const colour = [];
      for (let channel = 0; channel < 3; channel++) {
        const level = ownData(/** @type {object} */ (pixel), channel);
        if (typeof level !== 'number') return null;
        place(colour, channel, level);
      }
      place(copy, x, /** @type {Pixel} */ (/** @type {unknown} */ (colour)));
    }
    place(raster, y, copy);
  }
  return raster;
}

/**
 * The image a figure's art is read from, or '' when it keeps its stand-in: an image saved in the page, or a path on
 * the page's own server. Another server's image is never fetched by the Terminal preview (and could not be read).
 * @param {unknown} src
 */
export function artSource(src) {
  const url = safePageUrl(src, true);
  return apply(exec, ART_SOURCE, [url]) !== null ? url : '';
}

/** The numbers of an SGR parameter list, as `Number` reads each piece between semicolons. @param {string} params */
function codesOf(params) {
  /** @type {number[]} */ const codes = [];
  for (let from = 0, count = 0; ; count++) {
    const stop = apply(indexOf, params, [';', from]);
    place(codes, count, apply(SavedNumber, undefined, [apply(slice, params, stop < 0 ? [from] : [from, stop])]));
    if (stop < 0) return codes;
    from = stop + 1;
  }
}

/** @param {string} params @param {{ fg?: Pixel, bg?: Pixel }} pen */
function setPen(params, pen) {
  const codes = codesOf(params), at = (/** @type {number} */ index) => index < codes.length ? codes[index] : NaN;
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if ((code === 38 || code === 48) && at(i + 1) === 2) {
      /** @type {Pixel} */ const colour = [at(i + 2), at(i + 3), at(i + 4)];
      pen[code === 38 ? 'fg' : 'bg'] = colour;
      i += 4;
    } else if (code === 39) pen.fg = undefined;
    else if (code === 49) pen.bg = undefined;
  }
}

/** Each cell of one of renderTuiArt's truecolor rows as its [upper, lower] colours; anything else is refused with a
 * TypeError. @param {unknown} line @returns {[Pixel, Pixel][]} */
export function readArtRow(line) {
  if (typeof line !== 'string') refuse('an art row is a string');
  const pen = /** @type {{ fg?: Pixel, bg?: Pixel }} */ ({ __proto__: null });
  /** @type {[Pixel, Pixel][]} */ const cells = [];
  for (let at = 0; at < line.length;) {
    if (line[at] === ESC) {
      const end = apply(indexOf, line, ['m', at]);
      if (end < 0) refuse('a colour code has no end');
      setPen(apply(slice, line, [at + 2, end]), pen);
      at = end + 1;
      continue;
    }
    const glyph = line[at++];
    if (!pen.fg || !pen.bg) refuse('a half-block cell needs both colours');
    place(cells, cells.length, glyph === ART_CELL ? [pen.fg, pen.bg] : [pen.bg, pen.fg]);
  }
  return cells;
}

/**
 * A figure's art within `cols` cells and ART_ROWS rows, never scaled past one pixel per half cell, or null when
 * renderTuiArt draws none (too small, too flat, no pixels): the stand-in then stays. Pixels that are not own data
 * (a getter, a hole, a non-array, no rows) draw none; a proxy whose trap throws is refused with a TypeError.
 * @param {Raster | null | undefined} pixels @param {number} cols @returns {FigureArt | null}
 */
export function figureArt(pixels, cols) {
  /** @type {Raster | null} */ let raster;
  try {
    raster = readRaster(pixels);
  } catch {
    refuse('figure pixels cannot be read as data');
  }
  if (raster === null) return null;
  // Null-prototype bags: a key planted on Object.prototype (a `focalBand`) never crops the figure.
  const input = { __proto__: null, pixels: raster, fallback: /** @type {{}} */ ({ __proto__: null }) };
  const budget = { __proto__: null, cols, rows: ART_ROWS, mode: /** @type {const} */ ('truecolor') };
  const result = renderTuiArt(input, budget);
  if (result.kind !== 'art') return null;
  /** @type {string[]} */ const rows = [];
  /** @type {[Pixel, Pixel][][]} */ const cells = [];
  for (let i = 0; i < result.lines.length; i++) {
    const row = readArtRow(result.lines[i]);
    place(cells, i, row);
    place(rows, i, apply(repeat, ART_CELL, [row.length]));
  }
  return { rows, cells };
}
