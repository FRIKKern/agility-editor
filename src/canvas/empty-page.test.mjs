// A page with no blocks says so in the canvas, in one box across every column, not as a thin empty frame.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { renderCanvas } from './grid.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('an empty page draws one centred box that says it has no blocks; a page with blocks draws none', (t) => {
  const { window } = new JSDOM('<div data-slot="agility-canvas"></div>');
  t.after(() => window.close());
  globalThis.CSS ??= /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });
  const canvas = /** @type {HTMLElement} */ (window.document.querySelector('div'));
  const page = createM1Page();
  const state = { selected: [], lifted: null };
  assert.ok(renderCanvas(canvas, { ...page, blocks: [] }, 'wide', state));
  const [box, ...rest] = canvas.children;
  assert.equal(rest.length, 0);
  assert.equal(box.getAttribute('data-slot'), 'agility-canvas-empty');
  assert.equal(box.textContent, 'This page has no blocks yet.');
  const style = /** @type {HTMLElement} */ (box).style;
  assert.equal(style.gridColumn, '1 / -1', 'across every column');
  assert.equal([style.alignItems, style.justifyContent, style.textAlign].join(), 'center,center,center');
  assert.ok(parseFloat(style.minHeight) > 0, 'a clear box, not a thin one');
  assert.ok(renderCanvas(canvas, page, 'wide', state));
  assert.equal(canvas.querySelector('[data-slot=agility-canvas-empty]'), null);
  assert.equal(canvas.querySelectorAll('[data-slot=agility-block]').length, page.blocks.length);
});
