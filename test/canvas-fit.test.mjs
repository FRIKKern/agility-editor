// Below a Compact width the canvas fits the window, and the width line says so; a Wide width keeps 1:1 and scrolls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { renderCanvas } from '../src/canvas/grid.js';
import { createM1Page } from '../src/model/m1-page.js';
import { mountViewport } from '../src/chrome/viewport-mount.js';

/** @typedef {{target: HTMLElement, contentRect: {width: number}}} Box */
function setup(drawn) {
  const { window } = new JSDOM('<body><bp-agility><div data-slot="agility-canvas"></div></bp-agility></body>');
  /** @type {((entries: Box[]) => void)[]} */ const resizes = [];
  Object.assign(window, { ResizeObserver: class {
    constructor(/** @type {(entries: Box[]) => void} */ callback) { resizes.push(callback); }
    observe() {} disconnect() { resizes.length = 0; }
  } });
  const editor = /** @type {any} */ (window.document.querySelector('bp-agility'));
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  Object.assign(editor, { section: createM1Page(), frame: 'compact' });
  renderCanvas(canvas, editor.section, 'compact', { selected: [], lifted: null });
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
