// A figure drawn in the Terminal preview: renderTuiArt's truecolor half-blocks read back into what a frame row holds
// (one "▀" per cell, so the frame stays plain text a check can read) and what each cell paints (its upper and lower
// colour). A wide terminal draws the figure; a narrow one keeps its `[figure: alt]` stand-in (tui-rows.js).
import { safePageUrl } from '../model/page-url.js';
import { renderTuiArt } from './tui-art.js';

/** @typedef {import('./tui-art.js').Raster} Raster */
/** @typedef {import('./tui-art.js').Pixel} Pixel */
/** @typedef {{ rows: string[], cells: [Pixel, Pixel][][] }} FigureArt */

/** The narrowest Terminal width (in columns) that draws a figure as art. */
export const ART_COLS = 100;
/** The tallest a figure draws, in rows: room for its caption and the panes around it in a 24-line view. */
export const ART_ROWS = 8;
export const ART_CELL = '▀';
const ESC = String.fromCharCode(27);

/**
 * The image a figure's art is read from, or '' when it keeps its stand-in: an image saved in the page, or a path on
 * the page's own server. Another server's image is never fetched by the Terminal preview (and could not be read).
 * @param {unknown} src
 */
export function artSource(src) {
  const url = safePageUrl(src, true);
  return /^(?:data:|\/(?!\/))/i.test(url) ? url : '';
}

/** @param {string} params @param {{ fg?: Pixel, bg?: Pixel }} pen */
function setPen(params, pen) {
  const codes = params.split(';').map(Number);
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if ((code === 38 || code === 48) && codes[i + 1] === 2) {
      /** @type {Pixel} */ const colour = [codes[i + 2], codes[i + 3], codes[i + 4]];
      pen[code === 38 ? 'fg' : 'bg'] = colour;
      i += 4;
    } else if (code === 39) pen.fg = undefined;
    else if (code === 49) pen.bg = undefined;
  }
}

/** Each cell of a truecolor row as its [upper, lower] colours. @param {string} line @returns {[Pixel, Pixel][]} */
function readRow(line) {
  /** @type {{ fg?: Pixel, bg?: Pixel }} */ const pen = {};
  /** @type {[Pixel, Pixel][]} */ const cells = [];
  for (let at = 0; at < line.length;) {
    if (line[at] === ESC) {
      const end = line.indexOf('m', at);
      setPen(line.slice(at + 2, end), pen);
      at = end + 1;
      continue;
    }
    const glyph = line[at++];
    if (!pen.fg || !pen.bg) throw new TypeError('a half-block cell needs both colours');
    cells.push(glyph === ART_CELL ? [pen.fg, pen.bg] : [pen.bg, pen.fg]);
  }
  return cells;
}

/**
 * A figure's art within `cols` cells and ART_ROWS rows, never scaled past one pixel per half cell, or null when
 * renderTuiArt draws none (too small, too flat, no pixels): the stand-in then stays.
 * @param {Raster | null | undefined} pixels @param {number} cols @returns {FigureArt | null}
 */
export function figureArt(pixels, cols) {
  const result = renderTuiArt({ pixels, fallback: {} }, { cols, rows: ART_ROWS, mode: 'truecolor' });
  if (result.kind !== 'art') return null;
  const cells = result.lines.map(readRow);
  return { rows: cells.map((row) => ART_CELL.repeat(row.length)), cells };
}
