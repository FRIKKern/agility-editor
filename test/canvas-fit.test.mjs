// Below a Compact width the canvas fits the window, and the width line says so; a Wide width keeps 1:1 and scrolls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CANVAS_WORDS } from '../src/canvas/prose.js';
import { renderCanvas } from '../src/canvas/grid.js';
import { createM1Page } from '../src/model/m1-page.js';
import { startPage } from '../scripts/lib/start-page.mjs';
import { frameAt } from '../src/chrome/canvas-fit.js';
import { mountViewport } from '../src/chrome/viewport-mount.js';

/** @typedef {{target: HTMLElement, contentRect: {width: number}}} Box */
function setup(drawn, section = createM1Page()) {
  const { window } = new JSDOM('<body><bp-agility><div data-slot="agility-canvas"></div></bp-agility></body>');
  /** @type {((entries: Box[]) => void)[]} */ const resizes = [];
  Object.assign(window, { ResizeObserver: class {
    constructor(/** @type {(entries: Box[]) => void} */ callback) { resizes.push(callback); }
    observe() {} disconnect() { resizes.length = 0; }
  } });
  const editor = /** @type {any} */ (window.document.querySelector('bp-agility'));
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  Object.assign(editor, { section, frame: 'compact' });
  canvas.setAttribute('style', CANVAS_WORDS);
  renderCanvas(canvas, editor.section, 'compact', { selected: [], lifted: null, fitContent: true });
  // jsdom draws nothing: the canvas is as wide as `drawn.width`, the room the window leaves it.
  canvas.getBoundingClientRect = () => ({ width: Math.min(drawn.width, Number(canvas.dataset.viewport)) });
  const view = mountViewport(editor, { width: 375 });
  const status = view.bar.querySelector('[data-slot=agility-viewport-status]');
  function resize(contentWidth = drawn.width) {
    const entry = { target: canvas, contentRect: { width: contentWidth } };
    for (const callback of resizes) callback([entry]);
  }
  return { canvas, view, status, resize };
}

test('at a Compact width the canvas takes no more than the room there is, and a Wide width keeps 1:1', () => {
  const { canvas, view } = setup({ width: 375 });
  assert.equal(canvas.style.inlineSize, '375px');
  assert.match(canvas.style.maxInlineSize, /^calc\(100% \+ .*\*6\)$/, 'the editor plus both gutters');
  view.setWidth(430);
  assert.match(canvas.style.maxInlineSize, /^calc\(100% \+/);
  view.setWidth(768);
  assert.deepEqual([canvas.style.inlineSize, canvas.style.maxInlineSize], ['768px', ''], 'Wide still scrolls');
  view.destroy();
  assert.deepEqual([canvas.style.inlineSize, canvas.style.maxInlineSize], ['', '']);
});

test('the width line says when the canvas is narrowed to fit, and stops when a resize gives it room', () => {
  const drawn = { width: 320 };
  const { status, resize, canvas, view } = setup(drawn);
  const unit = () => canvas.style.getPropertyValue('--agility-vw');
  assert.equal(unit(), '3.2px');
  drawn.width = 350;
  resize();
  assert.equal(unit(), '3.5px');
  assert.equal(status.textContent, '375 px · Compact, fit to the window');
  drawn.width = 1000;
  resize();
  assert.equal(status.textContent, '375 px · Compact');
  assert.equal(unit(), '3.75px');
  drawn.width = 300;
  resize();
  assert.equal(status.textContent, '375 px · Compact, fit to the window');
  view.destroy();
  assert.equal(unit(), '');
});

test('the preview measures its own grid but fits and bleeds against the editor gutters', () => {
  const { canvas, view } = setup({ width: 1440 });
  assert.equal(canvas.style.getPropertyValue('--agility-vw'), '3.75px');
  assert.match(canvas.style.maxInlineSize, /var\(--editor-unit,/);
  assert.match(canvas.style.marginInline, /var\(--editor-unit,/);
  view.setWidth(430);
  assert.equal(canvas.style.getPropertyValue('--agility-vw'), '4.3px');
  view.destroy();
});

test('the gap cap follows the content box after insets and is released with the viewport', () => {
  const { canvas, resize, view } = setup({ width: 320 });
  resize(176);
  assert.match(canvas.style.columnGap, /176px \/ var\(--agility-cols\)/);
  resize(224);
  assert.match(canvas.style.columnGap, /224px \/ var\(--agility-cols\)/);
  view.destroy();
  assert.equal(canvas.style.columnGap, '');
});

test('the preview gutter follows actual blocks through clear, reset and unmount', async () => {
  const { canvas, view } = setup({ width: 375 });
  const gutter = () => canvas.style.getPropertyValue('--agility-gutter');
  const start = createM1Page();
  const empty = { ...createM1Page(), blocks: [] };
  for (const frame of Object.values(empty.layout.frames)) frame.places = {};
  const populated = gutter();
  assert.ok(populated);
  for (const section of [empty, start]) {
    renderCanvas(canvas, section, 'compact', { selected: [], lifted: null });
    await Promise.resolve(); // deliver the canvas mutation to the mounted viewport
    assert.equal(gutter(), section === empty ? '' : populated);
  }
  view.destroy();
  assert.equal(gutter(), '');
});

test('copy stress keeps the article type, paper and reading column when it replaces the canvas', () => {
  const { canvas, view } = setup({ width: 1440 }, startPage());
  for (const width of [375, 1440]) {
    view.setWidth(width);
    view.setStress('text+40%');
    const { preview } = view;
    assert.equal(preview.hidden, false);
    for (const key of ['font-family', 'font-size', 'line-height', '--cap', '--ink', '--agility-column', '--inset']) {
      const value = canvas.style.getPropertyValue(key);
      assert.ok(value, key);
      assert.equal(preview.style.getPropertyValue(key), value, key);
    }
    view.setStress('off');
  }
  view.destroy();
});

test('a desktop article at 20px keeps the 48em page breakpoint when switching presets', () => {
  const { canvas, view } = setup({ width: 1440 });
  canvas.style.fontSize = '20px';
  const root = canvas.ownerDocument.documentElement;
  root.style.fontSize = '16px';
  assert.equal(frameAt(768, canvas), 'wide');
  root.style.fontSize = '32px';
  assert.equal(frameAt(1440, canvas), 'compact');
  assert.equal(frameAt(1536, canvas), 'wide');
  view.destroy();
});

test('the article compacts spare rows without collapsing a custom grid on the same canvas', () => {
  const { canvas, view } = setup({ width: 1440 });
  for (const frame of ['compact', 'wide']) {
    const starter = startPage();
    starter.layout.frames.compact = { cols: 8 };
    for (const section of [starter, createM1Page()]) {
      // A full-width compact stack alone never selects the article presentation.
      const article = section === starter;
      renderCanvas(canvas, section, frame, { selected: [], lifted: null, fitContent: true });
      const row = 'var(--bark-grid-row-m, var(--agility-row-m))';
      assert.equal(canvas.style.getPropertyValue('--agility-row'), article ? 'calc(' + row + ' / 8)' : row);
      assert.equal(canvas.style.rowGap, article ? '0px' : '');
      assert.equal(Boolean(canvas.style.fontFamily), article);
      assert.equal(Boolean(canvas.style.getPropertyValue('--agility-column')), article);
    }
  }
  view.destroy();
});
