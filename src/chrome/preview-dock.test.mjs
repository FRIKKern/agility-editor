// The preview dock: first in main, so the open Email or Terminal preview reads right after the header and its switch,
// before the canvas; the wide Email layout's container; and a preview height that leaves the canvas half the window.
import { equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fitPreviews, mountPreviewDock } from './preview-dock.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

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
