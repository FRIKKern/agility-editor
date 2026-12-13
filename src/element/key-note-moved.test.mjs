import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { sayKey, syncKeyNote } from './key-note.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

// Polish window 78: a save that lands takes a line above the canvas away, so the focused block moves up with no
// scroll and no redraw. The note stayed where it was, on the block's top. The page getting shorter places it again.
test('the key note moves off the focus when the page gets shorter under it, with no scroll', () => {
  const { window } = new JSDOM('<main><div data-slot="agility-canvas" tabindex="0"></div></main><aside></aside>');
  try {
    const { document } = window;
    /** @type {(() => void)[]} */ const sized = [];
    Object.assign(window, { ResizeObserver: class { constructor(/** @type {() => void} */ fn) { sized.push(fn); }
      observe() {} disconnect() {} } });
    const canvas = /** @type {HTMLElement} */ (document.querySelector('[data-slot=agility-canvas]'));
    const sheet = /** @type {HTMLElement} */ (document.querySelector('aside'));
    sheet.style.position = 'sticky';
    const rect = (/** @type {number} */ top, /** @type {number} */ bottom) => /** @type {DOMRect} */ ({ top, bottom,
      left: 16, right: 374, width: 358, height: bottom - top });
    sheet.getBoundingClientRect = () => rect(500, 768);
    document.elementsFromPoint = (x, y) => (y > 500 ? [sheet, document.body] : [canvas, document.body]);
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    note.getBoundingClientRect = () => rect(700, 750);
    canvas.focus();
    canvas.getBoundingClientRect = () => rect(420, 480);
    sayKey(canvas, 'Row 5, column 1.');
    assert.equal(note.style.top, '354px', 'just above the focus');
    canvas.getBoundingClientRect = () => rect(372, 432);
    for (const again of sized) again();
    assert.equal(note.style.top, '434px', 'above the sheet again, clear of the focus that moved up under the words');
  } finally {
    window.close();
  }
});
