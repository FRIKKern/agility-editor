// The caret's line in an open text, where a page is laid out by hand: how far down the box, wherever the page is.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { caretLine } from './caret-line.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the caret’s line is as far down the text as the words before it take, and nothing is left on the page', () => {
  const { window: win } = new JSDOM('<i></i>'), doc = win.document;
  const text = Object.assign(doc.querySelector('i'), { value: 'a text that goes over several lines', selectionEnd: 0 });
  // Ten letters to a line, 20 px each, in a text that begins 100 px down.
  win.Element.prototype.getBoundingClientRect = /** @this {Element} */ function () {
    const before = this.localName === 'span' ? this.previousSibling?.textContent?.length ?? 0 : 0;
    return /** @type {DOMRect} */ ({ top: (this === text ? 100 : 0) + Math.floor(before / 10) * 20 });
  };
  for (const [at, top] of [[0, 96], [9, 96], [25, 136]]) {
    text.selectionEnd = at;
    assert.equal(caretLine(text), top, `${at} letters in`);
  }
  assert.equal(doc.body.children.length, 1);
});
