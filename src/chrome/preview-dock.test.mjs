// The preview dock: first in main, so the open Email or Terminal preview reads right after the header and its switch,
// before the canvas; the wide Email layout's container; and a preview height that leaves the canvas half the window.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fitPreviews, mountPreviewDock, room } from './preview-dock.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('the previews join a dock first in main, before the canvas and the details', () => {
  const { window } = new JSDOM('<!doctype html><header><nav></nav></header><main><p id="draft-error"></p>'
    + '<div id="agility-canvas"><div data-slot="agility-block" tabindex="0"></div></div>'
    + '<aside class="inspector"></aside><div class="details"></div></main>', { pretendToBeVisual: true });
  const doc = window.document;
  const $ = (/** @type {string} */ selector) => /** @type {HTMLElement} */ (doc.querySelector(selector));
  const dock = mountPreviewDock($('#agility-canvas'), $('.inspector'));
  mountSurfaceSwitch($('nav'), dock, $('#agility-canvas'));
  fitPreviews(dock, $('#agility-canvas'));
  deepEqual([...$('main').children].map((node) => node.id || node.className || node.getAttribute('data-slot')),
    ['agility-preview-dock', 'draft-error', 'agility-canvas', 'inspector', 'details']);
  deepEqual([...dock.children].map((node) => node.id), ['mail-preview', 'tui-preview']);
  equal($('.details').children.length, 0, 'nothing joins the details');
  // The inspector column spans the dock's row too, from 1660 px.
  equal($('.inspector').style.gridRow, '1 / span 7');
  for (const region of /** @type {HTMLElement[]} */ ([...dock.children])) {
    equal(region.hidden, true, 'Web shows no preview there');
    deepEqual([region.style.marginBlock, region.style.overflowY], ['1rem', 'auto']);
    ok(parseFloat(region.style.maxHeight) > 0, 'a preview has a height to scroll in');
  }
});

test('the wide Email layout asks the dock, the only container named preview', () => {
  ok(/@container preview \(width >= 58rem\) \{\s*#mail-preview \{/.test(html));
  ok(!/container: details/.test(html), 'the details row is no longer its container');
  const { window } = new JSDOM('<!doctype html><main><div id="c"></div></main>');
  const dock = mountPreviewDock(/** @type {HTMLElement} */ (window.document.getElementById('c')));
  equal(dock.style.getPropertyValue('container'), 'preview / inline-size');
});

test('a preview is at most half the window, less what sits between it and the canvas', () => {
  // 1440 × 900: the bar and its gaps are 98 px; 1rem under the preview.
  equal(room(900, 98, 16), 336);
  // 1440 × 900 at 200 % text: 450 - 122 - 32 = 296, over the 8rem floor (256).
  equal(room(900, 122, 32), 296);
  // A short window keeps 8rem: the heading and a few lines.
  equal(room(400, 98, 16), 128);
});
