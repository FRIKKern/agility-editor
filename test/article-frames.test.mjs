import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderLive } from '../scripts/lib/dev-live-page.mjs';
import { startPage } from '../scripts/lib/start-page.mjs';
import { articleColumn } from '../src/canvas/frames.js';
import { renderCanvas } from '../src/canvas/grid.js';
import { frameAt } from '../src/chrome/canvas-fit.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';

function canvas() {
  return new JSDOM('<body><div></div></body>').window.document.querySelector('div');
}

test('at 768px a 19px body on a 16px root gives the canvas and reader eight columns until 912px', () => {
  const grid = canvas(), page = startPage();
  const { body, documentElement } = grid.ownerDocument;
  documentElement.style.fontSize = '16px';
  body.style.fontSize = '19px';
  const html = renderLive({ section: page }, null);
  const rules = [...html.matchAll(/@container page \(width (?:<|>=) (\d+)em\) \{\s*\.canvas\{--agility-cols:(\d+)/g)];
  assert.deepEqual(rules.map(m => m.slice(1)), [['48', '8'], ['48', '24']]);
  for (const width of [768, 911, 912]) {
    const frame = frameAt(width, grid);
    renderCanvas(grid, page, frame, { selected: [], lifted: null });
    assert.equal(grid.dataset.cols, rules[width < 19 * Number(rules[0][1]) ? 0 : 1][2], width + 'px');
  }
});

test('a 19px article skin also overrides the default 16px at 768px', () => {
  const grid = canvas();
  grid.ownerDocument.documentElement.style.fontSize = '16px';
  grid.style.setProperty('--agility-type-body', '19px');
  grid.style.fontSize = '19px'; // jsdom does not resolve var() in computed font sizes.
  assert.equal(frameAt(768, grid), 'compact');
  assert.equal(frameAt(912, grid), 'wide');
});

function rhythm(grid, page, frame) {
  renderCanvas(grid, page, frame, { selected: [], lifted: null, fitContent: true });
  return [grid.style.getPropertyValue('--agility-row'), grid.style.rowGap];
}

for (const frame of ['wide', 'compact']) {
  test('centering only the heading leaves the two-column grid rhythm intact in ' + frame, () => {
    const grid = canvas(), page = createM1Page();
    const heading = page.layout.frames.wide.places.h1;
    heading.area = [1, 5, 4, 20];
    const before = rhythm(grid, page, frame);
    heading.area = [1, 5, 4, 21];
    assert.deepEqual(validateSection(page), []);
    assert.deepEqual(rhythm(grid, page, frame), before);
    assert.equal(articleColumn(page), false);
  });
}

test('a shifted, overlapping or missing place does not change the saved mode', () => {
  const page = startPage(), { places } = page.layout.frames.wide;
  assert.equal(articleColumn(page), true);
  places.p1.area = [4, 5, 6, 20];
  assert.equal(articleColumn(page), true);
  for (const area of [[4, 4, 6, 20], [3, 5, 6, 21], [10, 5, 12, 21]]) {
    places.p1.area = area;
    assert.equal(articleColumn(page), true, area.join('/'));
  }
  delete places.p1;
  assert.equal(articleColumn(page), true);
});

test('a pinned mobile composition keeps its own rhythm even when wide becomes a complete article', () => {
  const grid = canvas(), page = startPage();
  const mobile = structuredClone(page.layout.frames.compact);
  const heading = page.layout.frames.wide.places.h1;
  heading.area = [1, 5, 4, 20];
  const before = rhythm(grid, page, 'compact');
  heading.area = [1, 5, 4, 21];
  assert.deepEqual(rhythm(grid, page, 'compact'), before);
  assert.deepEqual(page.layout.frames.compact, mobile);
  assert.deepEqual(before, ['calc(var(--bark-grid-row-m, var(--agility-row-m)) / 8)', '0px']);
});

test('a horizontal group move preserves the heights of every row in the starter', () => {
  const grid = canvas(), page = startPage();
  const before = rhythm(grid, page, 'wide');
  for (const id of ['h1', 'p1']) {
    const area = page.layout.frames.wide.places[id].area;
    area[1] += 2;
    area[3] += 2;
  }
  assert.equal(articleColumn(page), true);
  assert.deepEqual(rhythm(grid, page, 'wide'), before);
});

test('the starter compact stack fits its content inside its actual padding and border', () => {
  const [row, gap] = rhythm(canvas(), startPage(), 'compact');
  assert.match(row, /\/ 8\)$/);
  assert.equal(gap, '0px');
});

test('the script-free starter heading keeps the same wrapping as its measured lines', () => {
  const html = renderLive({ section: startPage() }, null);
  assert.equal(/<script\b|text-wrap:\s*pretty/i.test(html), false);
});

test('compact article boxes keep the same track size past eight rows', () => {
  const grid = canvas(), page = startPage();
  const places = page.layout.frames.compact.places;
  for (const bottom of [14, 15, 16, 18]) {
    places.img.area = [6, 1, bottom, 9];
    places.a1.area = [bottom, 1, bottom + 2, 9];
    assert.deepEqual(validateSection(page), []);
    assert.deepEqual(rhythm(grid, page, 'compact'), rhythm(canvas(), startPage(), 'compact'));
    const image = grid.querySelector('[data-block-id=img]');
    const span = bottom - 6;
    const min = `calc(${span} * var(--bark-grid-row-m, var(--agility-row-m)) + ${span - 1} * var(--agility-gap))`;
    assert.equal(image.style.minBlockSize, span > 8 ? min : '');
    assert.equal(image.dataset.area, [6, 1, bottom, 9].join(','));
    assert.equal(grid.querySelector('[data-block-id=h1]').style.minBlockSize, '');
  }
});

test('a single remaining compact action keeps fitted tracks', () => {
  const page = startPage();
  page.blocks = page.blocks.filter(block => block.type === 'action');
  for (const frame of Object.values(page.layout.frames)) {
    const { a1 } = frame.places;
    frame.places = { a1: { area: [1, a1.area[1], 1 + a1.area[2] - a1.area[0], a1.area[3]] } };
  }
  assert.deepEqual(rhythm(canvas(), page, 'compact'), rhythm(canvas(), startPage(), 'compact'));
});

test('a bare grid keeps the authored cover box for a host that stretches the image to its cell', () => {
  const grid = canvas(), page = createM1Page();
  renderCanvas(grid, page, 'compact', { selected: [], lifted: null });
  assert.equal(grid.style.getPropertyValue('--agility-row'), 'var(--bark-grid-row-m, var(--agility-row-m))');
  assert.equal(grid.style.rowGap, '');
});
