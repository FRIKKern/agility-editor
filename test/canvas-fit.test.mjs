// Below a Compact width the canvas fits the window, and the width line says so; a Wide width keeps 1:1 and scrolls.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CANVAS_WORDS } from '../src/canvas/prose.js';
import { renderCanvas } from '../src/canvas/grid.js';
import { createM1Page } from '../src/model/m1-page.js';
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
