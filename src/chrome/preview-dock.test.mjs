// The preview dock: first in main, so the open Email or Terminal preview reads right after the header and its switch,
// before the canvas; the wide Email layout's container; and a preview height that leaves the canvas half the window.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { MORE, cap, fitPreviews, mountPreviewDock, room } from './preview-dock.js';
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
  // Each preview has its "More below" line right under it.
  deepEqual([...dock.children].map((node) => node.id || node.getAttribute('data-slot')),
    ['mail-preview', 'agility-preview-more', 'tui-preview', 'agility-preview-more']);
  equal($('.details').children.length, 0, 'nothing joins the details');
  // The inspector column spans the dock's row too, from 1660 px.
  equal($('.inspector').style.gridRow, '1 / span 7');
  for (const region of /** @type {HTMLElement[]} */ ([...dock.querySelectorAll(':scope > section')])) {
    equal(region.hidden, true, 'Web shows no preview there');
    deepEqual([region.style.marginBlock, region.style.overflowY], ['1rem', 'auto']);
    equal(region.style.scrollPaddingBlock, '8px', 'Tab brings a control in with its focus ring');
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

test('Terminal leaves half the window for the page even when a strip of title would show above the sheet', () => {
  // At 768 the header and its message take 73px. At 1440 the message fits in the row.
  // The last two layouts put the bar right at the sheet and leave more than 6rem of page, respectively.
  for (const [width, height, header, expected] of [
    [768, 1024, 73, 384], [1440, 900, 53, 328], [768, 1024, 106, 447], [1440, 1500, 53, 685],
  ]) {
    const { window } = new JSDOM('<main><article></article></main>');
    Object.assign(window, { innerWidth: width, innerHeight: height, matchMedia: () => ({ matches: true }) });
    const doc = window.document, editor = /** @type {HTMLElement} */ (doc.querySelector('article'));
    doc.documentElement.style.fontSize = '16px';
    const dock = mountPreviewDock(editor), mail = doc.createElement('section'), terminal = doc.createElement('section');
    terminal.id = 'tui-preview';
    mail.id = 'mail-preview';
    mail.hidden = true;
    dock.append(mail, terminal);
    const below = 49;
    dock.getBoundingClientRect = () => new window.DOMRect(0, header, width, 0);
    editor.getBoundingClientRect = () => new window.DOMRect(0, header + below, width, height);
    fitPreviews(dock, editor);
    const box = parseFloat(terminal.style.maxHeight);
    ok(box + 16 + below <= height / 2, `${width} × ${height}: the canvas keeps its half`);
    equal(box, expected);
    equal(parseFloat(mail.style.maxHeight), room(height, below, 16));
    window.close();
  }
});

test('a header that ends below the sheet still leaves the preview a cap: 8rem, never none', () => {
  // 1280 × 720 at 200 % text: 205 px above the sheet is under 8rem.
  equal(cap(292, 205, 32), 256);
  equal(cap(292, 95, 32), 256);
  // 390 × 844 at 200 % text: the header ends below 62 % of the window, so the room above the sheet is negative.
  equal(cap(room(844, 300, 32), Math.floor(844 * 0.62 - 700 - 32), 32), 256);
  // 320 × 568 at 200 % text, the same.
  equal(cap(room(568, 300, 32), Math.floor(568 * 0.62 - 650 - 32), 32), 256);
  // With room above the sheet, the lower of the two, as before.
  equal(cap(336, 280, 16), 280);
  equal(cap(336, Infinity, 16), 336);
});

test('under a preview taller than its box, "More below" shows until it is scrolled to the end, and never speaks',
  async () => {
    const { window } = new JSDOM('<!doctype html><main><div id="c"></div></main>', { pretendToBeVisual: true });
    const doc = window.document;
    const editor = /** @type {HTMLElement} */ (doc.getElementById('c'));
    const dock = mountPreviewDock(editor);
    const region = doc.createElement('section');
    region.hidden = true;
    dock.append(region);
    fitPreviews(dock, editor);
    const more = /** @type {HTMLElement} */ (region.nextElementSibling);
    const frame = () => new Promise((done) => window.requestAnimationFrame(() => done(undefined)));
    // jsdom has no layout: the box shows 200 px of 500.
    let top = 0;
    Object.defineProperties(region, { scrollHeight: { get: () => 500 }, clientHeight: { get: () => 200 },
      scrollTop: { get: () => top } });
    const seen = () => [more.hidden, more.style.visibility];
    deepEqual([more.textContent, more.getAttribute('aria-hidden'), more.getAttribute('role')],
      ['More below \u2193', 'true', null]);
    equal(MORE, 'More below \u2193');
    equal(more.hidden, true, 'a closed preview has no cue');
    region.hidden = false;
    await frame();
    deepEqual(seen(), [false, ''], 'open, with more below');
    // It sits in the 1rem under the box, so it takes no room of its own and covers nothing.
    deepEqual([more.style.marginTop, more.style.height], ['-1rem', '1rem']);
    top = 298;
    region.dispatchEvent(new window.Event('scroll'));
    await frame();
    deepEqual(seen(), [false, ''], 'two pixels short of the end');
    top = 300;
    region.dispatchEvent(new window.Event('scroll'));
    await frame();
    deepEqual(seen(), [false, 'hidden'], 'scrolled to the end');
    top = 0;
    region.dispatchEvent(new window.Event('scroll'));
    await frame();
    deepEqual(seen(), [false, '']);
    region.hidden = true;
    await frame();
    equal(more.hidden, true, 'closing the preview hides it too');
  });

test('content that arrives above a focused control in a preview scrolls its box by as much as the control moved',
  async () => {
    const { window } = new JSDOM('<!doctype html><main><div id="c"><p tabindex="0">Block</p></div></main>',
      { pretendToBeVisual: true });
    const doc = window.document;
    const editor = /** @type {HTMLElement} */ (doc.getElementById('c'));
    const dock = mountPreviewDock(editor);
    const region = doc.createElement('section');
    const control = doc.createElement('p');
    control.tabIndex = 0;
    region.append(doc.createElement('h2'), control);
    dock.append(region);
    fitPreviews(dock, editor);
    const settled = () => new Promise((done) => window.setTimeout(done, 0));
    // jsdom has no layout: the control is 40 px into the box, plus what arrives above it, less what the box scrolled.
    let above = 0, top = 0;
    Object.defineProperty(region, 'scrollTop', { get: () => top, set: (/** @type {number} */ to) => { top = to; } });
    control.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 40 + above - top });
    control.focus();
    above = 352;
    region.insertBefore(doc.createElement('div'), control);
    await settled();
    equal(top, 352, 'the box scrolls by the 352 px that arrived, so the control stays where it was');
    // The author scrolls back to the top: a scroll is never undone, even when content arrives before its event.
    top = 0;
    region.append(doc.createElement('p'));
    await settled();
    equal(top, 0, 'the author’s own scroll stands');
    // Focus outside the preview: the browser's own scroll anchoring is left alone.
    /** @type {HTMLElement} */ (doc.querySelector('#c [tabindex]')).focus();
    above = 700;
    region.prepend(doc.createElement('div'));
    await settled();
    equal(top, 0, 'nothing scrolls for a focus outside');
  });

test('a step to a Terminal pane outside the box scrolls the box by the least that shows it whole, with ring room',
  async () => {
    const { window } = new JSDOM('<!doctype html><main><div id="c"></div></main>', { pretendToBeVisual: true });
    const doc = window.document;
    const editor = /** @type {HTMLElement} */ (doc.getElementById('c'));
    const dock = mountPreviewDock(editor);
    const region = doc.createElement('section');
    const pre = doc.createElement('pre');
    pre.textContent = '┌──┐\n│a │\n└──┘\n┏━━┓\n┃b ┃\n┗━━┛';
    pre.dataset.focusBlock = 'a';
    region.append(pre);
    dock.append(region);
    fitPreviews(dock, editor);
    const settled = () => new Promise((done) => window.setTimeout(done, 0));
    // jsdom has no layout: the box is 200 px tall at the window's top, and the heavy pane is where `pane` says.
    let top = 0, pane = { top: 300, bottom: 400 };
    Object.defineProperties(region, { clientHeight: { get: () => 200 },
      scrollTop: { get: () => top, set: (/** @type {number} */ to) => { top = to; } } });
    region.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 0 });
    /** @type {string[]} */ const ranges = [];
    window.Range.prototype.getBoundingClientRect = function () {
      ranges.push(this.toString());
      return /** @type {DOMRect} */ ({ ...pane });
    };
    pre.dataset.focusBlock = 'b';
    await settled();
    equal(top, 208, 'scrolled down until the pane ends 8 px above the box\'s bottom edge, no further');
    deepEqual(ranges, ['┏━━┓\n┃b ┃\n┗━━┛'], 'the heavy pane, corner to corner');
    pane = { top: -40, bottom: 60 };
    pre.dataset.focusBlock = 'a';
    await settled();
    equal(top, 160, 'a pane above the box: scrolled up until it starts 8 px under the box\'s top');
    pane = { top: 20, bottom: 120 };
    pre.dataset.focusBlock = 'b';
    await settled();
    equal(top, 160, 'a pane already in view moves nothing');
    pane = { top: 300, bottom: 700 };
    pre.dataset.focusBlock = 'a';
    await settled();
    equal(top, 452, 'a pane taller than the box starts at its top');
    pre.dataset.focusBlock = 'a';
    region.hidden = true;
    pre.dataset.focusBlock = 'b';
    delete pre.dataset.focusBlock;
    pre.dataset.focusBlock = 'a';
    await settled();
    equal(top, 452, 'a closed preview, the same block again, or a first block moves nothing');
  });
