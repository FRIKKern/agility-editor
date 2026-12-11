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
  /** The page's size observers: the canvas and the inspector settle after the step, not with it. */
  const watching = new Set();
  Object.assign(window, {
    scrollBy: (/** @type {number} */ _x, /** @type {number} */ y) => { scrolled += y; },
    ResizeObserver: class {
      constructor(/** @type {() => void} */ cb) { this.cb = cb; }
      observe() { watching.add(this); }
      disconnect() { watching.delete(this); }
    },
  });
  const resized = () => { for (const watch of watching) watch.cb(); };
  const el = /** @type {any} */ (doc.createElement('bp-agility'));
  el[STANDALONE_HISTORY] = () => createStack();
  // The block comes back at once; its inspector opens a moment later, above the panel too.
  el.undo = () => { grown += 176; return true; };
  el.redo = () => { grown -= 176; return true; };
  const settle = (/** @type {number} */ more) => { grown += more; resized(); };
  doc.body.append(el);
  mountStandaloneHistory(el, /** @type {any} */ ({}));
  const hosts = /** @type {HTMLElement[]} */ ([...doc.querySelectorAll('ui-toolbar-button')]);
  const [undo, redo] = hosts.map((host) => /** @type {HTMLElement} */ (host.querySelector('[data-slot]')));
  for (const host of hosts) {
    host.removeAttribute('disabled'); // as with a step on either side
    // As in BarkUI, the host draws no box (display: contents): only the control inside it has a place.
    host.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 0 });
  }
  for (const slot of [undo, redo]) {
    slot.getBoundingClientRect = () => /** @type {DOMRect} */ ({ top: 700 + grown - scrolled });
  }
  const press = (/** @type {HTMLElement} */ slot) => {
    slot.tabIndex = 0;
    slot.focus();
    slot.click();
  };
  press(undo);
  settle(47);
  deepEqual([grown, scrolled, undo.getBoundingClientRect().top], [223, 223, 700],
    'Undo brought a block back above the panel: the page scrolls with it and Undo stays put');
  press(redo);
  settle(-47);
  deepEqual([grown, scrolled, redo.getBoundingClientRect().top], [0, 0, 700], 'Redo took it away again');
  // Once focus leaves the button, a later change in size is the page's own: nothing scrolls for it.
  /** @type {HTMLElement} */ (doc.activeElement).blur();
  settle(30);
  equal(scrolled, 0);
  // A step from elsewhere (the editor's own Undo, a shortcut) moves nothing for the panel.
  el.undo();
  equal(scrolled, 0);
});
