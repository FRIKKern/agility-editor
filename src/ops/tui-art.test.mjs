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
const sgr = new RegExp(String.fromCharCode(27) + '\\[[0-9;]+m', 'g');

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

test('square art occupies twice as many columns as rows and fits either limiting budget', () => {
  const pixels = raster(16, 16, (x) => x < 8 ? LOW : HIGH);
  /** @type {Mode[]} */
  const modes = ['truecolor', 'braille', 'mono'];
  for (const mode of modes) {
    for (const [cols, rows, artCols, artRows] of [[40, 40, 16, 8], [8, 40, 8, 4], [40, 3, 6, 3]]) {
      const result = renderTuiArt({ pixels, fallback }, { cols, rows, mode });
      assert.equal(result.kind, 'art');
      assert.equal(result.cols, artCols);
      assert.equal(result.rows, artRows);
      assert.equal(result.lines.length, artRows);
      for (const line of result.lines) assert.equal(line.replace(sgr, '').length, artCols);
    }
  }
});

test('a focal band selects the source region before aspect fitting', () => {
  const pixels = raster(16, 8, (x, y) => x >= 8 && y < 4 && x < 12 ? HIGH : LOW);
  const result = renderTuiArt({ pixels, fallback, focalBand: [0.5, 0, 1, 0.5] },
    { cols: 12, rows: 8, mode: 'mono' });
  assert.deepEqual(result, {
    kind: 'art', mode: 'mono', cols: 8, rows: 2, lines: ['####    ', '####    '], fallback,
  });
});

test('fractional focal edges produce deterministic area-weighted samples', () => {
  const pixels = raster(8, 4, (x) => x < 3 ? LOW : HIGH);
  const result = renderTuiArt({ pixels, fallback, focalBand: [0.0625, 0, 0.5625, 1] }, { cols: 4, rows: 2 });
  assert.equal(result.kind, 'art');
  for (const line of result.lines) {
    assert.equal(line.replace(sgr, ''), '▀▀▀▀');
    assert.ok(line.includes(csi + '38;2;123;123;123;48;2;123;123;123m'));
  }
});

test('Braille maps each of the eight subpixels to its own dot without emitting ANSI', () => {
  for (const [index, dot] of [1, 8, 2, 16, 4, 32, 64, 128].entries()) {
    const pixels = raster(8, 8, (x, y) => x % 2 + (y % 4) * 2 === index ? HIGH : LOW);
    const result = renderTuiArt({ pixels, fallback }, { cols: 4, rows: 2, mode: 'braille' });
    const line = String.fromCharCode(10240 + dot).repeat(4);
    assert.deepEqual(result, { kind: 'art', mode: 'braille', cols: 4, rows: 2, lines: [line, line], fallback });
  }
});

test('a checkerboard survives Braille sampling and rolls back when the requested mode averages it away', () => {
  const pixels = raster(8, 8, (x, y) => (x + y) % 2 ? LOW : HIGH);
  const input = { pixels, fallback };
  assert.equal(renderTuiArt(input, { cols: 4, rows: 2, mode: 'braille' }).kind, 'art');
  assert.deepEqual(renderTuiArt(input, { cols: 4, rows: 2 }), { kind: 'card', reason: 'contrast', fallback });
  assert.deepEqual(renderTuiArt(input, { cols: 4, rows: 2, mode: 'mono' }),
    { kind: 'card', reason: 'contrast', fallback });
});

test('flat and low-contrast samples return the original Stage 1 alt and caption', () => {
  for (const pixels of [raster(8, 8, () => HIGH), raster(8, 8, (x) => x < 4 ? HIGH : [240, 232, 222])]) {
    const result = renderTuiArt({ pixels, fallback }, { cols: 8, rows: 4 });
    assert.deepEqual(result, { kind: 'card', reason: 'contrast', fallback });
    assert.strictEqual(result.fallback, fallback);
  }
});

test('the contrast floor uses the luminance ratio of the sampled tuples', () => {
  const budget = { cols: 4, rows: 2 };
  const render = (level) => renderTuiArt({ pixels: raster(4, 4, (x) => x < 2 ? [0, 0, 0] : [level, level, level]),
    fallback }, budget);
  assert.deepEqual(render(89), { kind: 'card', reason: 'contrast', fallback });
  assert.equal(render(90).kind, 'art');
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

test('invalid focal bands and unknown capabilities return the Stage 1 card', () => {
  const pixels = raster(8, 8, (x) => x < 4 ? LOW : HIGH);
  /** @type {import('./tui-art.js').Bounds[]} */
  const bands = [[0, 0, 0, 1], [0, 0, 2, 1], [0, NaN, 1, 1], [0, , 1, 1]];
  for (const focalBand of bands) {
    assert.deepEqual(renderTuiArt({ pixels, focalBand, fallback }, { cols: 8, rows: 4 }),
      { kind: 'card', reason: 'focal-band', fallback });
  }
  const mode = /** @type {Mode} */ (String('unknown'));
  assert.deepEqual(renderTuiArt({ pixels, fallback }, { cols: 8, rows: 4, mode }),
    { kind: 'card', reason: 'mode', fallback });
});
