/** @typedef {readonly [number, number, number]} Pixel */
/** @typedef {readonly (readonly Pixel[])[]} Raster */
/** @typedef {readonly [number, number, number, number]} Bounds */
/** @typedef {{ alt?: string | null, caption?: unknown }} MediaFallback */
/** @typedef {'truecolor' | 'braille' | 'mono'} Mode */
/** @typedef {'dimensions' | 'raster' | 'focal-band' | 'contrast' | 'mode'} CardReason */
/** @typedef {{ pixel: Pixel, light: number }} Sample */

const MIN_COLS = 4;
const MIN_ROWS = 2;
const MIN_CONTRAST = 3;
const CSI = String.fromCharCode(27) + '[';
const DOTS = [[1, 8], [2, 16], [4, 32], [64, 128]];
const LINEAR = Array.from({ length: 256 }, (_, channel) => {
  const level = channel / 255;
  return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4;
});

/** @param {Raster} pixels */
function validRaster(pixels) {
  const width = pixels[0]?.length;
  if (!width) return false;
  for (const row of pixels) {
    if (!Array.isArray(row) || row.length !== width) return false;
    for (const pixel of row) {
      if (!Array.isArray(pixel) || pixel.length !== 3) return false;
      for (const channel of pixel) {
        if (!Number.isInteger(channel) || channel < 0 || channel > 255) return false;
      }
    }
  }
  return true;
}

/** @param {unknown} band @returns {band is Bounds} */
function validBand(band) {
  if (!Array.isArray(band) || band.length !== 4) return false;
  for (const edge of band) if (!Number.isFinite(edge) || edge < 0 || edge > 1) return false;
  const [left, top, right, bottom] = band;
  return left < right && top < bottom;
}

/** Average each source pixel by its overlap with the sample box.
 * @param {Raster} pixels @param {number} left @param {number} top @param {number} right @param {number} bottom
 * @returns {Sample}
 */
function sample(pixels, left, top, right, bottom) {
  let r = 0, g = 0, b = 0;
  for (let y = Math.floor(top); y < bottom; y++) {
    const height = Math.min(y + 1, bottom) - Math.max(y, top);
    for (let x = Math.floor(left); x < right; x++) {
      const area = height * (Math.min(x + 1, right) - Math.max(x, left));
      const pixel = pixels[y][x];
      r += area * pixel[0];
      g += area * pixel[1];
      b += area * pixel[2];
    }
  }
  const area = (right - left) * (bottom - top);
  /** @type {Pixel} */
  const pixel = [Math.round(r / area), Math.round(g / area), Math.round(b / area)];
  const light = 0.2126 * LINEAR[pixel[0]] + 0.7152 * LINEAR[pixel[1]] + 0.0722 * LINEAR[pixel[2]];
  return { pixel, light };
}

/** @param {Raster} pixels @param {Bounds} bounds @param {number} cols @param {number} rows */
function sampleGrid(pixels, [left, top, right, bottom], cols, rows) {
  const x = (index) => left + (right - left) * (index / cols);
  const y = (index) => top + (bottom - top) * (index / rows);
  let low = 1, high = 0;
  const grid = Array.from({ length: rows }, (_, row) => {
    const start = y(row);
    const end = row + 1 === rows ? bottom : y(row + 1);
    return Array.from({ length: cols }, (_, col) => {
      const cell = sample(pixels, x(col), start, col + 1 === cols ? right : x(col + 1), end);
      low = Math.min(low, cell.light);
      high = Math.max(high, cell.light);
      return cell;
    });
  });
  return { grid, low, high };
}

/** Use the polarity that changes fewer palette entries. Reset both entries at the end of each row. */
function halfBlocks(/** @type {Sample[]} */ top, /** @type {Sample[]} */ bottom) {
  let line = '', fg, bg;
  for (let col = 0; col < top.length; col++) {
    const upper = top[col].pixel.join(';');
    const lower = bottom[col].pixel.join(';');
    const upChanges = Number(fg !== upper) + Number(bg !== lower);
    const downChanges = Number(fg !== lower) + Number(bg !== upper);
    const invert = downChanges < upChanges;
    const [nextFg, nextBg] = invert ? [lower, upper] : [upper, lower];
    const params = [];
    if (fg !== nextFg) params.push('38;2;' + nextFg);
    if (bg !== nextBg) params.push('48;2;' + nextBg);
    if (params.length) line += CSI + params.join(';') + 'm';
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
    line += dots ? String.fromCharCode(10240 + dots) : ' ';
  }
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
export function renderTuiArt({ pixels, focalBand, fallback }, { cols, rows, mode = 'truecolor' }) {
  const card = (/** @type {CardReason} */ reason) => ({ kind: /** @type {const} */ ('card'), reason, fallback });
  if (!Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) || cols < MIN_COLS || rows < MIN_ROWS) {
    return card('dimensions');
  }
  if (mode !== 'truecolor' && mode !== 'braille' && mode !== 'mono') return card('mode');
  if (!Array.isArray(pixels) || !validRaster(pixels)) return card('raster');
  const width = pixels[0].length, height = pixels.length;
  /** @type {Bounds} */
  let bounds = [0, 0, width, height];
  if (focalBand != null) {
    if (!validBand(focalBand)) return card('focal-band');
    const [left, top, right, bottom] = focalBand;
    bounds = [left * width, top * height, right * width, bottom * height];
  }
  const bandWidth = bounds[2] - bounds[0], bandHeight = bounds[3] - bounds[1];
  if (bandWidth < MIN_COLS || bandHeight < 2 * MIN_ROWS
    || bandWidth * (2 * rows) < bandHeight * MIN_COLS || bandHeight * cols < bandWidth * (2 * MIN_ROWS)) {
    return card('dimensions');
  }
  const scale = Math.min(1, cols / bandWidth, 2 * rows / bandHeight);
  const artCols = Math.round(bandWidth * scale), artRows = Math.round(bandHeight * scale / 2);
  const samplesAcross = mode === 'braille' ? 2 : 1;
  const samplesDown = { truecolor: 2, braille: 4, mono: 1 }[mode];
  const { grid, low, high } = sampleGrid(pixels, bounds, artCols * samplesAcross, artRows * samplesDown);
  if ((high + 0.05) / (low + 0.05) < MIN_CONTRAST) return card('contrast');

  const threshold = (low + high) / 2;
  const lines = Array.from({ length: artRows }, (_, row) => {
    if (mode === 'truecolor') return halfBlocks(grid[row * 2], grid[row * 2 + 1]);
    if (mode === 'braille') return brailleRow(grid, threshold, row, artCols);
    return grid[row].map(({ light }) => light >= threshold ? '#' : ' ').join('');
  });
  return { kind: /** @type {const} */ ('art'), mode, cols: artCols, rows: artRows, lines, fallback };
}
