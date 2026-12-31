// The Terminal preview's figures as pictures: a wide frame draws the starting triangle as half-block art once its image
// is read, painted cell by cell, with its alt text for a reader; a narrow frame, or an unreadable image, keeps the
// `[image: alt]` stand-in.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startImage, startPage } from '../../scripts/lib/start-page.mjs';
import { inColumns } from '../../test-support/column-draft.mjs';
import { pngPixels } from '../../test-support/png-pixels.mjs';
import { renderTuiFrame, validateTuiFrame } from '../ops/tui-render.js';
import { createTuiFigures } from './tui-figures.js';
import { project } from './tui-project.js';

const ALT = 'A triangle centered on a plain background.';
const triangle = pngPixels(startImage().body);

/** Just enough of a document for createTuiFigures: elements with attributes, styles and words. */
const doc = /** @type {Document} */ (/** @type {unknown} */ ({
  createElement: (tag) => ({ tag, attrs: {}, style: { cssText: '' }, textContent: '',
    setAttribute(key, value) { this.attrs[key] = value; } }),
}));
const pre = () => ({ textContent: '', children: /** @type {any[]} */ ([]), replaceChildren(...nodes) {
  this.children = nodes;
  this.textContent = nodes.map((node) => typeof node === 'string' ? node : node.textContent).join('');
} });

function setup(read = async () => triangle, document = doc) {
  const reads = [];
  let redraws = 0;
  const figures = createTuiFigures(document, () => redraws++, async (_, src) => {
    reads.push(src);
    return read();
  });
  return { figures, reads, redraws: () => redraws };
}

const view = (cols) => project(inColumns(startPage()), { cols, frame: 'wide' }, undefined);

test('a wide frame draws the starting figure as art once its image is read, above its caption', async () => {
  const { figures, reads, redraws } = setup();
  const { panes, blocks, sectionId } = view(120);
  deepEqual(figures.prepare(panes, 120), {}, 'nothing to draw until the image is read');
  deepEqual(reads, ['/media/start-shape.png']);
  await setImmediate();
  equal(redraws(), 1, 'reading the image asks for a redraw');
  const art = figures.prepare(panes, 120);
  deepEqual(Object.keys(art), ['img']);
  equal(art.img.length, 8);
  deepEqual(reads, ['/media/start-shape.png'], 'an image is read once');
  const frame = renderTuiFrame(panes, { cols: 120, focusId: 'img', sectionId, art });
  deepEqual(validateTuiFrame(frame, 120, { blocks, focusId: 'img' }), []);
  ok(!frame.includes('[image: '));
  // At 120 columns the figure is the right-hand column beside the paragraph: the art is sized to that pane.
  const lines = frame.split('\n'), first = lines.findIndex((line) => line.includes('▀'));
  match(lines[first], /^│ .+ │  ┃ {3}▀{24} +┃$/u);

  const target = pre();
  deepEqual(figures.paint(/** @type {any} */ (target), frame), new Set(['img']));
  equal(target.textContent, frame, 'the frame reads the same as plain text');
  const spans = target.children.filter((node) => typeof node !== 'string');
  const [name, ...cells] = spans;
  deepEqual(name.attrs, { role: 'img', 'aria-label': ALT });
  ok(cells.length >= 20, 'runs of cells, each painted');
  for (const cell of cells) {
    equal(cell.attrs['aria-hidden'], 'true');
    match(cell.textContent, /^▀+$/u);
    const half = '#[\\da-f]{6} 50%';
    const paint = new RegExp(`block-size: 1lh; color: transparent; background: linear-gradient\\(${half}, ${half}\\);`);
    match(cell.style.cssText, paint);
  }
  equal(cells.reduce((sum, cell) => sum + cell.textContent.length, 0), 192, 'every cell of 24 by 8 is painted');

  const again = target.children;
  deepEqual(figures.paint(/** @type {any} */ (target), frame), new Set(['img']));
  equal(target.children, again, 'an unchanged frame is not repainted');
});

test('a narrow frame keeps the stand-in and reads no image', () => {
  const { figures, reads } = setup();
  const { panes } = view(80);
  deepEqual(figures.prepare(panes, 80), {});
  deepEqual(reads, []);
  const frame = renderTuiFrame(panes, { cols: 80, focusId: 'img' });
  const target = pre();
  deepEqual(figures.paint(/** @type {any} */ (target), frame), new Set());
  equal(target.textContent, frame);
  deepEqual(target.children, [], 'plain text, no painted cells');
  ok(frame.includes(`[image: ${ALT}]`));
});

test('an image the page cannot read keeps the stand-in without a redraw', async () => {
  const { figures, redraws } = setup(async () => null);
  const { panes } = view(100);
  figures.prepare(panes, 100);
  await setImmediate();
  equal(redraws(), 0);
  deepEqual(figures.prepare(panes, 100), {});
});

test('a flat raster keeps its stand-in and paints no art', async () => {
  const { figures } = setup(async () => triangle.map((row) => row.map(() => triangle[0][0])));
  const { panes } = view(120);
  figures.prepare(panes, 120);
  await setImmediate();
  const art = figures.prepare(panes, 120);
  const frame = renderTuiFrame(panes, { cols: 120, focusId: 'img', art });
  deepEqual(figures.paint(/** @type {any} */ (pre()), frame), new Set());
  ok(frame.includes('[image: A triangle') && !frame.includes('▀'), 'the stand-in wraps inside its column');
});

test('the figure cache evicts sources outside the current section', async () => {
  const { figures, reads, redraws } = setup();
  const { panes } = view(120);
  figures.prepare(panes, 120);
  figures.prepare([], 120);
  await setImmediate();
  equal(redraws(), 0, 'the evicted read does not redraw');
  deepEqual(figures.prepare(panes, 120), {});
  await setImmediate();
  equal(figures.prepare(panes, 120).img.length, 8);
  deepEqual(reads, ['/media/start-shape.png', '/media/start-shape.png']);
});

test('a figure saved inside the page draws as art too', async () => {
  const { figures, reads } = setup();
  const section = startPage();
  const data = `data:image/png;base64,${startImage().body.toString('base64')}`;
  Object.assign(section.blocks.find(({ type }) => type === 'figure'), { src: data });
  const { panes } = project(section, { cols: 100, frame: 'wide' }, undefined);
  figures.prepare(panes, 100);
  await setImmediate();
  deepEqual(reads, [data]);
  equal(figures.prepare(panes, 100).img.length, 8);
});

test('art in a column pane is sized to that column at 100 and 120, and paints only rows it finds', async () => {
  // A 4:1 raster would draw 64 cells wide at the full frame width.
  const wide = triangle.map((row) => [...row, ...row, ...row, ...row]);
  for (const cols of [100, 120]) {
    const { figures } = setup(async () => cols === 120 ? wide : triangle);
    const { panes, sectionId } = view(cols);
    figures.prepare(panes, cols);
    await setImmediate();
    const art = figures.prepare(panes, cols);
    const frame = renderTuiFrame(panes, { cols, focusId: 'img', sectionId, art });
    const rows = frame.split('\n').filter((line) => line.includes('▀'));
    ok(art.img?.length, `${cols} columns: figure art is prepared`);
    ok(art.img.every((row) => row.length <= 52), 'art fits in the right column');
    equal(rows.length, art.img.length, `${cols} columns: every art row is drawn`);
    for (const row of rows) match(row, /^│ .+ │  ┃ {3}▀+ *┃$/u, `${cols} columns: art in the right column`);
    const target = pre();
    deepEqual(figures.paint(/** @type {any} */ (target), frame), new Set(['img']));
    equal(target.textContent, frame);
    // A frame drawn without the art (another width's layout) paints nothing, so Differences keep the stand-in.
    const plain = renderTuiFrame(panes, { cols, focusId: 'img', sectionId });
    deepEqual(figures.paint(/** @type {any} */ (pre()), plain), new Set());
  }
});

test('scheme refresh keeps painted art until the current read settles', async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const document = {
    ...doc,
    defaultView: { matchMedia(query) {
      equal(query, '(prefers-color-scheme: dark)');
      return media;
    } },
  };
  /** @type {Array<(raster: typeof triangle | null) => void>} */ const settle = [];
  const { figures, reads, redraws } = setup(() => new Promise((resolve) => settle.push(resolve)),
    /** @type {Document} */ (/** @type {unknown} */ (document)));
  const { panes } = view(120);
  const target = pre();
  const render = () => {
    const art = figures.prepare(panes, 120);
    const frame = renderTuiFrame(panes, { cols: 120, focusId: 'img', art });
    return figures.paint(/** @type {any} */ (target), frame);
  };
  const flip = () => {
    const before = redraws();
    media.matches = !media.matches;
    media.dispatchEvent(new Event('change'));
    equal(redraws(), before + 1, 'a media change asks for a redraw');
    deepEqual(render(), new Set(['img']));
  };

  render();
  settle[0](triangle);
  await setImmediate();
  deepEqual(render(), new Set(['img']));
  const firstPaint = target.children;

  flip();
  equal(reads.length, 2, 'one new read for the new scheme');
  deepEqual(render(), new Set(['img']));
  equal(reads.length, 2, 'redrawing while pending uses the same read');
  equal(target.children, firstPaint, 'the art stays painted while the new raster is pending');

  flip();
  equal(reads.length, 3, 'one new read when switching back');
  const before = redraws();
  settle[1](triangle);
  await setImmediate();
  equal(redraws(), before, 'the old scheme cannot request a redraw');
  deepEqual(render(), new Set(['img']));
  equal(target.children, firstPaint, 'the old scheme cannot replace the painted art');

  settle[2](triangle.map((row) => row.toReversed()));
  await setImmediate();
  equal(redraws(), before + 1);
  deepEqual(render(), new Set(['img']));
  notEqual(target.children, firstPaint, 'the current scheme replaces the painted art');

  flip();
  settle[3](null);
  await setImmediate();
  equal(redraws(), before + 3, 'a failed refresh asks for a redraw');
  deepEqual(render(), new Set());
  ok(target.textContent.includes('[image: A triangle'), 'the stand-in, wrapped inside its column');
  figures.destroy();
});

test('art in a right-hand column survives a scheme flip, sized and painted in that column', async () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const document = { ...doc, defaultView: { matchMedia: () => media } };
  /** @type {Array<(raster: typeof triangle | null) => void>} */ const settle = [];
  const { figures, reads } = setup(() => new Promise((resolve) => settle.push(resolve)),
    /** @type {Document} */ (/** @type {unknown} */ (document)));
  const { panes, sectionId } = view(120);
  const target = pre();
  const render = () => {
    const frame = renderTuiFrame(panes, { cols: 120, focusId: 'img', sectionId, art: figures.prepare(panes, 120) });
    return { frame, ids: figures.paint(/** @type {any} */ (target), frame) };
  };
  /** @param {string} frame @param {string} when */
  const inRightColumn = (frame, when) => {
    const rows = frame.split('\n').filter((line) => line.includes('▀'));
    equal(rows.length, 8, `${when}: every art row is drawn`);
    for (const row of rows) match(row, /^│ .+ │  ┃ {3}▀{24} +┃$/u, `${when}: art in the right-hand column`);
    equal(target.textContent, frame, `${when}: the painted frame reads as the plain frame`);
  };

  render();
  settle[0](triangle);
  await setImmediate();
  let { frame, ids } = render();
  deepEqual(ids, new Set(['img']));
  inRightColumn(frame, 'first read');
  const firstPaint = target.children;

  media.matches = true;
  media.dispatchEvent(new Event('change'));
  ({ frame, ids } = render());
  equal(reads.length, 2, 'the flip reads the image again');
  deepEqual(ids, new Set(['img']), 'the column art stays painted while the new read is pending');
  inRightColumn(frame, 'pending');
  equal(target.children, firstPaint);

  settle[1](triangle.map((row) => row.toReversed()));
  await setImmediate();
  ({ frame, ids } = render());
  deepEqual(ids, new Set(['img']));
  inRightColumn(frame, 'after the flip');
  notEqual(target.children, firstPaint, 'the new scheme repaints the column art');
  figures.destroy();
});
