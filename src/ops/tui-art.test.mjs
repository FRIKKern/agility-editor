import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTuiArt } from './tui-art.js';

/** @typedef {import('./tui-art.js').Raster} Raster */
/** @typedef {import('./tui-art.js').Pixel} Pixel */
/** @typedef {import('./tui-art.js').Mode} Mode */

const LOW = /** @type {const} */ ([11, 22, 33]);
const HIGH = /** @type {const} */ ([234, 223, 212]);
const fallback = Object.freeze({ kind: 'media', alt: 'Ridgeline at dawn', caption: { text: 'Trail viewpoint' } });
const csi = String.fromCharCode(27) + '[';

/** @param {number} cols @param {number} rows @param {(x: number, y: number) => Pixel} pixel @returns {Raster} */
function raster(cols, rows, pixel) {
  return Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => pixel(x, y)));
}

test('half blocks retain upper and lower samples while reusing palette entries and resetting every row', () => {
  const pixels = raster(4, 4, (x, y) => (x + y) % 2 ? HIGH : LOW);
  const input = Object.freeze({ pixels: Object.freeze(pixels.map((row) => Object.freeze(row))), fallback });
  const budget = Object.freeze({ cols: 4, rows: 2 });
  const result = renderTuiArt(input, budget);
  const line = csi + '38;2;11;22;33;48;2;234;223;212m▀▄▀▄' + csi + '39;49m';
  assert.deepEqual(result, { kind: 'art', mode: 'truecolor', cols: 4, rows: 2, lines: [line, line], fallback });
  assert.deepEqual(renderTuiArt(input, budget), result);
  assert.deepEqual(input.pixels, raster(4, 4, (x, y) => (x + y) % 2 ? HIGH : LOW));
});

test('a focal band selects the source region before aspect fitting', () => {
  const pixels = raster(16, 8, (x, y) => x >= 8 && y < 4 && x < 12 ? HIGH : LOW);
  const result = renderTuiArt({ pixels, fallback, focalBand: [0.5, 0, 1, 0.5] },
    { cols: 12, rows: 8, mode: 'mono' });
  assert.deepEqual(result, {
    kind: 'art', mode: 'mono', cols: 8, rows: 2, lines: ['####    ', '####    '], fallback,
  });
});

test('a checkerboard survives Braille sampling and rolls back when the requested mode averages it away', () => {
  const pixels = raster(8, 8, (x, y) => (x + y) % 2 ? LOW : HIGH);
  const input = { pixels, fallback };
  assert.equal(renderTuiArt(input, { cols: 4, rows: 2, mode: 'braille' }).kind, 'art');
  assert.deepEqual(renderTuiArt(input, { cols: 4, rows: 2 }), { kind: 'card', reason: 'contrast', fallback });
  assert.deepEqual(renderTuiArt(input, { cols: 4, rows: 2, mode: 'mono' }),
    { kind: 'card', reason: 'contrast', fallback });
});

test('insufficient budgets and thin images or crops return the card before emitting art', () => {
  const pixels = raster(8, 8, (x) => x < 4 ? LOW : HIGH);
  const card = { kind: 'card', reason: 'dimensions', fallback };
  for (const [cols, rows] of [[3, 9], [9, 1], [0, 0], [NaN, 9], [8, Infinity], [8, 2.5]]) {
    assert.deepEqual(renderTuiArt({ pixels, fallback }, { cols, rows }), card);
  }
  assert.deepEqual(renderTuiArt({ pixels, fallback, focalBand: [0, 0, 1, 0.25] }, { cols: 40, rows: 40 }), card);
  const wide = raster(24, 8, (x) => x < 12 ? LOW : HIGH);
  assert.deepEqual(renderTuiArt({ pixels: wide, fallback }, { cols: 8, rows: 8 }), card);
  const tall = raster(8, 24, (x) => x < 4 ? LOW : HIGH);
  assert.deepEqual(renderTuiArt({ pixels: tall, fallback }, { cols: 8, rows: 3 }), card);
});

test('missing, ragged, sparse, and invalid raster inputs roll back without partial output', () => {
  const goodRow = [LOW, HIGH, LOW, HIGH];
  const badRows = [
    [], [LOW, HIGH], [LOW, , LOW, HIGH], [LOW, HIGH, [0, , 0], HIGH],
    [LOW, HIGH, [0, 256, 0], HIGH], [LOW, HIGH, [0, 0.5, 0], HIGH], [LOW, HIGH, [0, NaN, 0], HIGH],
  ];
  const rasters = [undefined, null, [], [goodRow, , goodRow, goodRow],
    ...badRows.map((row) => [goodRow, row, goodRow, goodRow])];
  for (const candidate of rasters) {
    const pixels = /** @type {Raster} */ (candidate);
    assert.deepEqual(renderTuiArt({ pixels, fallback }, { cols: 8, rows: 4 }),
      { kind: 'card', reason: 'raster', fallback });
  }
});
