// An Email or Terminal that opens while words hang under the row at the top needs room for them. It has it in the frame
// it is drawn in. When the room came after the press that opened it, its buttons went down from under the next press.
import { deepEqual } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepRowInView } from './top-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('a preview that opens while words hang has its room at once, with no press or scroll to wait for', () => {
  const { window: win } = new JSDOM('<header><p data-hang><b></b></p></header>'
    + '<main><div data-slot=agility-preview-dock><section hidden></section></div></main>');
  const doc = win.document, find = (/** @type {string} */ part) => /** @type {HTMLElement} */ (doc.querySelector(part));
  /** Runs what waits for a new size of `node`, as the browser does before it draws. */
  let sized = (/** @type {Element} */ node) => { void node; };
  win.ResizeObserver = /** @type {any} */ (class {
    /** @param {() => void} run */
    constructor(run) {
      const seen = new Set();
      this.observe = (/** @type {Element} */ node) => { seen.add(node); };
      sized = (node) => { if (seen.has(node)) run(); };
    }
  });
  const header = find('header'), said = find('p'), dock = find('[data-slot=agility-preview-dock]');
  for (const size of ['clientHeight', 'offsetHeight']) Object.defineProperty(said, size, { value: 20 });
  keepRowInView({ doc, header, bar: null, steps: null, said, small: () => false });
  const room = () => [dock.style.marginBlockStart, doc.documentElement.style.getPropertyValue('--hang')];
  deepEqual(room(), ['', '20px'], 'closed, the room is over the canvas');
  find('section').hidden = false;
  sized(dock);
  deepEqual(room(), ['20px', '0px']);
});
