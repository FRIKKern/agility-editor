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

test('an edit hint makes room for a validation error even when the grid row does not grow', () => {
  const { window } = new JSDOM('<main><div id="canvas"><ui-textarea aria-label="Paragraph">'
    + '<textarea data-slot="agility-text"></textarea></ui-textarea></div></main><aside></aside>');
  try {
    const { document } = window;
    const canvas = /** @type {HTMLElement} */ (document.getElementById('canvas'));
    const box = /** @type {HTMLTextAreaElement} */ (document.querySelector('textarea'));
    const sheet = /** @type {HTMLElement} */ (document.querySelector('aside'));
    const host = /** @type {HTMLElement} */ (box.parentElement);
    const rect = (top, bottom) => /** @type {DOMRect} */ ({ top, bottom, left: 16, right: 304, width: 288,
      height: bottom - top });
    sheet.style.position = 'sticky';
    sheet.getBoundingClientRect = () => rect(500, 768);
    document.elementsFromPoint = (x, y) => y > 500 ? [sheet] : [canvas];
    box.getBoundingClientRect = () => rect(96, 144);
    const resizing = new Map();
    window.ResizeObserver = class {
      constructor(fn) { this.observe = node => resizing.set(node, fn); }
      disconnect() {}
      unobserve() {}
    };
    box.focus();
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    note.getBoundingClientRect = () => rect(572, 752);
    sayKey(canvas, 'Enter saves, Esc cancels.');
    assert.equal(note.style.top, '304px');
    const error = document.createElement('span');
    error.textContent = 'Cannot be empty.';
    error.getBoundingClientRect = () => rect(156, 455);
    window.Range.prototype.getClientRects = () => [error.getBoundingClientRect()];
    host.append(error);
    resizing.get(host)?.();
    assert.equal(note.style.top, '572px', 'the sheet leaves the focus and error clear');
  } finally {
    window.close();
  }
});

test('at 320px a tall edit note uses the bottom margin before covering the next caption', () => {
  const { window } = new JSDOM('<main><div><ui-textarea aria-label="Paragraph">'
    + '<textarea data-slot="agility-text"></textarea></ui-textarea>'
    + '<figcaption>Caption</figcaption></div></main><aside></aside>');
  try {
    const { document } = window;
    const canvas = document.querySelector('div'), box = document.querySelector('textarea');
    const sheet = document.querySelector('aside');
    const rect = (top, bottom) => /** @type {DOMRect} */ ({ left: 16, right: 304, width: 288, top, bottom,
      height: bottom - top });
    Object.assign(window, { innerWidth: 320, innerHeight: 844 });
    sheet.style.position = 'sticky';
    sheet.getBoundingClientRect = () => rect(520, 844);
    document.elementsFromPoint = (x, y) => y >= 520 ? [sheet] : [canvas];
    box.getBoundingClientRect = () => rect(20, 130);
    const caption = document.querySelector('figcaption');
    caption.getBoundingClientRect = () => rect(175, 215);
    window.Range.prototype.getClientRects = () => [caption.getBoundingClientRect()];
    box.focus();
    syncKeyNote(canvas, ['p1']);
    const note = /** @type {HTMLElement} */ (canvas.nextElementSibling);
    note.getBoundingClientRect = () => rect(518, 828);
    sayKey(canvas, 'Enter at the end adds a paragraph.');
    const y = parseFloat(note.style.top);
    assert.ok(y >= 520 && y + 310 <= 844, note.style.top);
  } finally {
    window.close();
  }
});
