// Under 1660 px the pinned sheet is capped at 38dvh. Where the page leaves more room under the canvas, the sheet sits
// in the page and takes that room down to the window's bottom edge, so its last field isn't cut off under Apply.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const frame = () => new Promise((done) => setTimeout(done, 5));

test('the sheet takes the room under the canvas, never less than its cap, and never grows on a scroll', async (t) => {
  const { window } = new JSDOM('<main><bp-agility><div data-slot="agility-canvas"></div></bp-agility>'
    + '<aside class="inspector"></aside></main>');
  t.after(() => window.close());
  const { document: doc } = window;
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
  window.requestAnimationFrame = (/** @type {() => void} */ run) => setTimeout(run);
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: createM1Page(), selected: ['a1'], fields: [], readOnly: false,
  });
  let canvasBottom = 288;
  editor.getBoundingClientRect = () => ({ top: 0, bottom: canvasBottom });
  const aside = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
  const sheet = { position: 'sticky', bottom: '0px', maxHeight: '321px', marginTop: '0px' };
  let pinned = true;
  const style = window.getComputedStyle.bind(window);
  const flow = { position: 'static', bottom: 'auto', maxHeight: 'none' };
  window.getComputedStyle = /** @type {any} */ ((/** @type {Element} */ node, /** @type {string} */ pseudo) =>
    node === aside ? (pinned ? sheet : flow) : style(node, pseudo));
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector: aside, getDraft: () => undefined }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  await frame();
  assert.equal(aside.style.maxHeight, '556px', 'in the page under the canvas: down to the window bottom');
  canvasBottom = 700;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '', 'less room than the cap: pinned at the cap, over the canvas');
  canvasBottom = 100;
  window.dispatchEvent(new window.Event('resize'));
  await frame();
  assert.equal(aside.style.maxHeight, '744px');
  canvasBottom = 40;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '744px', 'scrolling never grows it: nothing in it moves under the pointer');
  canvasBottom = 300;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '544px', 'scrolling back up gives the room back');
  pinned = false;
  window.dispatchEvent(new window.Event('scroll'));
  await frame();
  assert.equal(aside.style.maxHeight, '', 'not a sheet: no cap of its own');
});
