// The editor on a page with columns, in a small stand-in for the browser: drags by px, and keys.
import { columnsPage } from '../../test-support/columns-page.mjs';
import { drawnOrder } from '../canvas/article-order.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

/** The editor on `page`, with rows and columns of 40 px. @param {any} page */
export function open(page, frame = 'wide') {
  const { el, doc } = mount({ frame }, page), before = el.section;
  const canvas = /** @type {any} */ (el.querySelector('[data-slot="agility-canvas"]'));
  const node = (/** @type {string} */ id) => /** @type {any} */ (el.querySelector(`[data-block-id="${id}"]`));
  doc.defaultView.getComputedStyle = () => ({ gridTemplateColumns: '30px '.repeat(Number(canvas.dataset.cols)),
    columnGap: '10px', rowGap: '10px', gridTemplateRows: '30px '.repeat(14), borderLeftWidth: '0px',
    borderTopWidth: '0px' });
  const stored = [before];
  let held, box;
  el.addEventListener('bp-agility:ops', () => { stored.push(el.section); });
  Object.assign(canvas, { getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture: (n) => { held = n; },
    hasPointerCapture: (n) => held === n, releasePointerCapture: () => { held = null; } });
  return {
    /** The page each time it was stored. What is lifted, or held with Alt, is only shown so far. */
    stored,
    /** Where the dashed box of the last drag stood: its top and its height. */
    box: () => box,
    el, before, note: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
    order: () => drawnOrder(el.section, frame).split('\0').join(' '),
    /** Drags the chosen blocks by px, or the right edge of one. */
    drag(/** @type {string[]} */ ids, /** @type {number} */ x, /** @type {number} */ y, altKey = false, edge = false) {
      for (const { id } of el.section.blocks) {
        const [r0, c0, r1, c1] = node(id).getAttribute('data-area').split(',').map(Number);
        node(id).getBoundingClientRect = () => ({ left: (c0 - 1) * 40, top: (r0 - 1) * 40,
          width: (c1 - c0) * 40 - 10, height: (r1 - r0) * 40 - 10 });
      }
      el.select(ids);
      const send = (type, target, dx, dy) => dispatchFrom(target, type, { isPrimary: true, button: 0, pointerId: 3,
        clientX: 400 + dx, clientY: 200 + dy, shiftKey: false, altKey });
      send('pointerdown', edge ? node(ids[0]).querySelector('[data-resize="e"]') : node(ids[0]), 0, 0);
      send('pointermove', canvas, x, y);
      const { cursor } = canvas.style;
      const { top, height } = canvas.querySelector('[data-slot="agility-ghost"]')?.style ?? {};
      box = [parseFloat(top), parseFloat(height)];
      send('pointerup', canvas, x, y);
      return cursor;
    },
    alt(/** @type {string[]} */ ids, /** @type {string} */ key, times = 1) {
      el.select(ids);
      node(ids[0]).focus();
      for (let i = 0; i < times; i++) dispatchFrom(doc.activeElement, 'keydown', { key, altKey: true });
      dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false });
    },
    press(/** @type {string} */ key, shiftKey = false, altKey = false) {
      dispatchFrom(doc.activeElement, 'keydown', { key, shiftKey, altKey });
    },
    /** Lets go of Alt, which ends a row of keys. */
    release() { dispatchFrom(el, 'keyup', { key: 'Alt', altKey: false }); },
  };
}

/** Pages the rows' own rule has no say on: uneven rows, and an old page where a block lies on others. */
export function uneven() {
  const page = columnsPage(2);
  page.layout.frames.wide.places.c0p.area = [3, 5, 5, 13];
  page.layout.frames.wide.places.c0h.area = [5, 5, 6, 13];
  page.layout.frames.wide.places.c0t.area = [5, 13, 6, 21];
  page.layout.frames.wide.places.c1p.area = [3, 13, 4, 21];
  page.layout.frames.wide.places.c1h.area = [4, 13, 5, 21];
  page.layout.frames.wide.places.c1t.area = [8, 13, 9, 21];
  return page;
}
/** @returns {any} */
export function lying() {
  const page = columnsPage(2);
  page.layout.frames.wide.places.quote.area = [5, 5, 6, 21];
  return page;
}
