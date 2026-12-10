// A figure drawn as half-block art in a wide Terminal (decision 0008, Stage 2): the starting triangle, read back from
// renderTuiArt into plain "▀" rows and each cell's two colours, drawn above its caption inside the pane's frame.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startImage } from '../../scripts/lib/start-page.mjs';
import { pngPixels } from '../../test-support/png-pixels.mjs';
import { createM1Page } from '../model/m1-page.js';
import { ART_CELL, ART_COLS, ART_ROWS, figureArt } from './tui-figure-art.js';
import { renderTuiFrame, validateTuiFrame } from './tui-render.js';

const triangle = pngPixels(startImage().body);
const CAPTION = 'A study in simple shapes.';
const ALT = 'A triangle centered on a plain background.';
const block = createM1Page().blocks.find(({ type }) => type === 'figure');
const pane = Object.freeze({ id: 'img', type: 'figure', title: CAPTION, block,
  fallback: Object.freeze({ kind: 'media', alt: ALT, caption: CAPTION }) });
const heading = Object.freeze({ id: 'h1', type: 'heading', title: 'Welcome',
  block: { id: 'h1', type: 'heading', level: 1 } });
const blocks = [{ id: 'h1', type: 'heading', level: 1, label: 'Welcome' }, { id: 'img', figure: true, label: CAPTION }];
const inner = (cols) => cols - 6;

test('the starting triangle reads back as rows of cells, each with its upper and lower colour', () => {
  const art = figureArt(triangle, inner(120));
  assert.ok(art);
  // 360 by 240 pixels scale to 8 rows of two pixels each: 24 cells across, never stretched.
  assert.equal(art.rows.length, ART_ROWS);
  assert.deepEqual(new Set(art.rows), new Set([ART_CELL.repeat(24)]));
  assert.deepEqual(art.cells.map((row) => row.length), Array(ART_ROWS).fill(24));
  const light = (pixel) => pixel.every((channel) => channel > 128);
  const [top, bottom] = [art.cells[0], art.cells.at(-1)];
  assert.ok(light(top[0][0]) && light(top[0][1]), 'the corner is the light ground');
  assert.ok(!light(art.cells.at(-2)[12][0]), 'the base of the triangle is dark');
  assert.ok(bottom.every((cell) => cell.every(light)), 'the ground runs on below the base');
  assert.ok(top.every(([upper]) => light(upper)), 'the sky above the apex is light');
  for (const row of art.cells) for (const cell of row) for (const pixel of cell) assert.equal(pixel.length, 3);
  assert.deepEqual(figureArt(triangle, inner(120)), art, 'the same image draws the same art');
});

test('no pixels, a flat image or too little room draws no art', () => {
  assert.equal(figureArt(null, 114), null);
  assert.equal(figureArt([], 114), null);
  const grey = /** @type {const} */ ([120, 120, 120]);
  const flat = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => grey));
  assert.equal(figureArt(flat, 114), null, 'no contrast to draw');
  assert.equal(figureArt(triangle, 3), null);
});

test('a wide Terminal draws the art above the caption, inside the pane and under the focus border', () => {
  assert.equal(ART_COLS, 100);
  const art = figureArt(triangle, inner(120));
  const frame = renderTuiFrame([heading, pane], { cols: 120, focusId: 'img', art: { img: art.rows } });
  const lines = frame.split('\n');
  const start = lines.findIndex((line) => line.startsWith('┏'));
  assert.ok(start > 0, 'the focused figure pane has the heavy border');
  assert.deepEqual(lines.slice(start + 1, start + 1 + ART_ROWS).map((line) => line.slice(0, 4) + line.slice(4, 28)),
    Array(ART_ROWS).fill('┃   ' + ART_CELL.repeat(24)));
  assert.equal(lines[start + 1 + ART_ROWS].slice(4, -2).trimEnd(), CAPTION);
  assert.ok(!frame.includes('[figure: '), 'the art replaces the stand-in');
  assert.deepEqual(validateTuiFrame(frame, 120, { blocks, focusId: 'img' }), []);
  assert.ok(lines.includes('│   ═══════' + ' '.repeat(120 - 13) + ' │'), 'the heading keeps its underline');
});

test('without art, or with rows that do not fit, the figure keeps its stand-in', () => {
  const plain = renderTuiFrame([pane], { cols: 80 });
  assert.match(plain, /\[figure: A triangle centered on a plain background\.\]/u);
  assert.equal(renderTuiFrame([pane], { cols: 80, art: { img: [ART_CELL.repeat(200)] } }), plain);
  assert.equal(renderTuiFrame([pane], { cols: 80, art: { img: ['not art'] } }), plain);
  assert.equal(renderTuiFrame([pane], { cols: 80, art: { other: [ART_CELL] } }), plain);
  assert.deepEqual(validateTuiFrame(plain, 80, { blocks: blocks.slice(1) }), []);
});

test('art rows on a pane that is not a figure fail the frame check', () => {
  const frame = renderTuiFrame([pane], { cols: 80, art: { img: [ART_CELL.repeat(20)] } });
  assert.deepEqual(validateTuiFrame(frame, 80, { blocks: blocks.slice(1) }), []);
  const findings = validateTuiFrame(frame, 80, { blocks: [{ id: 'img', label: CAPTION }] });
  assert.deepEqual(findings.map(({ code }) => code), ['label']);
});
