// An embedded <bp-agility> with no `frame` follows its own width, and a page that gets a row of three may fit another
// layout in the same room. While the author writes on the canvas the layout stays: drawing another would close the box.
// It changes when the writing ends, whichever way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { fitFrame } from '../src/element/fit-frame.js';

/** An element of the given width with a canvas and an open text box. @param {number} width */
function written(width) {
  const { window } = new JSDOM('<x-host><div data-slot="agility-canvas"><p></p></div></x-host>');
  const { document } = window, box = document.createElement('textarea'), room = { width };
  const host = /** @type {any} */ (document.querySelector('x-host'));
  const canvas = /** @type {HTMLElement} */ (document.querySelector('[data-slot="agility-canvas"]'));
  /** @type {string[]} */ const drawn = [];
  /** @type {(() => void)[]} */ const sizes = [];
  Object.assign(window, { ResizeObserver: class {
    constructor(/** @type {() => void} */ run) { sizes.push(run); } observe() {} disconnect() {}
  } });
  Object.assign(host, { getBoundingClientRect: () => room,
    attributeChangedCallback: (_name, _old, /** @type {string} */ next) => drawn.push(next) });
  const fit = fitFrame(host, () => []);
  fit.observe();
  drawn.length = 0;
  const open = () => { box.dataset.slot = 'agility-text'; canvas.firstElementChild?.append(box); };
  return { fit, box, canvas, drawn, open, resize(next) { room.width = next; for (const run of sizes) run(); } };
}

test('a page that gets a row of three keeps its layout until the open heading is written', async () => {
  const { fit, box, canvas, drawn, open } = written(800);
  canvas.dataset.columnLimit = '61.5';
  open();
  await pause(10);
  assert.deepEqual([fit.frame, drawn], ['wide', []]);
  box.value = 'Boats';
  box.remove();
  await pause(10);
  assert.deepEqual([fit.frame, drawn], ['compact', ['compact']]);
});

test('so does a resize, and Enter that goes on in another box', async () => {
  const { fit, box, drawn, open, resize } = written(1200);
  open();
  resize(500);
  box.remove();
  open();
  await pause(10);
  assert.deepEqual([fit.frame, drawn], ['wide', []], 'the next box is open already');
  resize(1200);
  resize(500);
  box.remove();
  await pause(10);
  assert.deepEqual([fit.frame, drawn], ['compact', ['compact']], 'once');
});

test('back at the old width before the writing ends, nothing is drawn again', async () => {
  const { fit, box, drawn, open, resize } = written(1200);
  open();
  resize(500);
  resize(1200);
  box.remove();
  await pause(10);
  assert.deepEqual([fit.frame, drawn], ['wide', []]);
});
