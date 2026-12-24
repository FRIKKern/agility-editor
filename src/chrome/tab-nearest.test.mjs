import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { mountTabNearest } from './tab-nearest.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A page whose details hold Field name below the window; `grid` is the inspector beside the canvas. */
function page(grid) {
  const { window } = new JSDOM(`<!doctype html><main style="display: ${grid ? 'grid' : 'block'}">
    <bp-agility><div tabindex="0" id="block"></div></bp-agility>
    <aside class="inspector"><ui-button><button data-slot="button" id="delete">Delete block</button></ui-button></aside>
    <div class="details"><ui-field><input data-slot="input" id="name" aria-label="Field name"></ui-field></div>
    </main>`);
  const doc = window.document;
  /** @type {[string, ScrollIntoViewOptions | boolean | undefined][]} */ const scrolls = [];
  window.HTMLElement.prototype.scrollIntoView = function (options) { scrolls.push([this.id, options]); };
  // Below an 800 px window, as Field name was at 1680.
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return /** @type {DOMRect} */ ({ top: 1300, bottom: 1336 });
  };
  Object.defineProperty(window, 'innerHeight', { value: 800 });
  mountTabNearest(doc);
  const tabTo = (/** @type {string} */ id, key = 'Tab') => {
    doc.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true }));
    doc.getElementById(id).focus();
  };
  return { doc, scrolls, tabTo };
}

test('beside the inspector column, Tab onto a control below the window scrolls it only as far as needed', () => {
  const { scrolls, tabTo } = page(true);
  tabTo('name');
  assert.deepEqual(scrolls, [['name', { block: 'nearest', inline: 'nearest', behavior: 'instant' }]]);
});

test('focus not moved by Tab, the sheet, the column and the canvas keep their own scroll', () => {
  const keys = page(true);
  keys.tabTo('name', 'ArrowDown');
  assert.deepEqual(keys.scrolls, [], 'not by Tab');
  const sheet = page(false);
  sheet.tabTo('name');
  assert.deepEqual(sheet.scrolls, [], 'below 1660 px a pinned sheet may cover the lower edge');
  const own = page(true);
  own.tabTo('delete');
  own.tabTo('block');
  assert.deepEqual(own.scrolls, [], 'the inspector column and the canvas scroll their own');
});
