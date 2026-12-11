// Undo and Redo in the History panel change the canvas above it. The pressed button keeps its place on screen, so
// the focus the author is on never scrolls out of the window when a step brings a block back or takes one away.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createStack, STANDALONE_HISTORY } from '../history/stack.js';
import { mountStandaloneHistory } from './standalone-history.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('Undo and Redo in the History panel keep the focused button where it was on screen', () => {
  const { window } = new JSDOM('<!doctype html><main><div class="details"></div></main>');
  const doc = window.document;
  /** How far the canvas above the panel has grown, and how far the page has scrolled to make up for it. */
  let grown = 0;
  let scrolled = 0;
  const frames = [];
  Object.assign(window, {
    scrollBy: (/** @type {number} */ _x, /** @type {number} */ y) => { scrolled += y; },
    requestAnimationFrame: (/** @type {() => void} */ cb) => frames.push(cb),
  });
  const el = /** @type {any} */ (doc.createElement('bp-agility'));
  el[STANDALONE_HISTORY] = () => createStack();
  el.undo = () => { grown += 223; return true; };
  el.redo = () => { grown -= 223; return true; };
  doc.body.append(el);
  mountStandaloneHistory(el, /** @type {any} */ ({}));
  const [undo, redo] = /** @type {HTMLElement[]} */ ([...doc.querySelectorAll('ui-toolbar-button')]);
  for (const host of [undo, redo]) {
    host.removeAttribute('disabled'); // as with a step on either side
    host.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 700 + grown - scrolled });
  }
  const press = (/** @type {HTMLElement} */ host) => {
    const slot = /** @type {HTMLElement} */ (host.querySelector('[data-slot=toolbar-button]'));
    slot.tabIndex = 0;
    slot.focus();
    slot.click();
    // The canvas can settle a frame or two later; each frame keeps the button in place too.
    while (frames.length) frames.shift()();
  };
  press(undo);
  deepEqual([grown, scrolled, undo.getBoundingClientRect().top], [223, 223, 700],
    'Undo brought a block back above the panel: the page scrolls with it and Undo stays put');
  press(redo);
  deepEqual([grown, scrolled, redo.getBoundingClientRect().top], [0, 0, 700], 'Redo took it away again');
  // A step from elsewhere (the editor's own Undo, a shortcut) moves nothing for the panel.
  doc.body.focus();
  el.undo();
  equal(scrolled, 0);
});
