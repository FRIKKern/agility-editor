// The standalone page with no blocks: the canvas offers Start again (Reset), a real tab stop, and the inspector says
// the same instead of asking for a selection. Once the blocks are back, focus goes to the first one.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { renderCanvas } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { createNewPage } from '../model/new-page.js';
import { mountBlockInspector } from './block-inspector-row.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const tick = () => new Promise((done) => setTimeout(done, 5));

test('an empty page offers Start again on the canvas, and the inspector says what to do', async (t) => {
  const { window } = new JSDOM('<ui-button id="reset"><button type="button" data-slot="button">Reset</button>'
    + '</ui-button><bp-agility><div data-slot="agility-canvas" tabindex="-1"></div></bp-agility>'
    + '<aside class="inspector"></aside>');
  t.after(() => window.close());
  const { document: doc } = window;
  globalThis.CSS ??= /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });
  const page = createM1Page();
  const focused = [];
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    section: { ...page, blocks: [] }, selected: [], fields: [], readOnly: false,
    focusBlock: (/** @type {string} */ id) => { focused.push(id); return true; },
  });
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-canvas]'));
  const draw = () => renderCanvas(canvas, editor.section, 'wide', { selected: [], lifted: null });
  draw();
  let resets = 0;
  doc.getElementById('reset')?.addEventListener('click', () => { resets += 1; });
  Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: window.DOMParser });
  try {
    const inspector = /** @type {HTMLElement} */ (doc.querySelector('.inspector'));
    mountBlockInspector(/** @type {any} */ ({ doc, editor, inspector, getDraft: () => undefined }));
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser');
  }
  const note = () => doc.querySelector('[data-slot=agility-block-empty]')?.textContent;
  assert.equal(note(), 'This page has no blocks yet. Use Start again on the canvas for a page to write on.');
  const box = canvas.querySelector('[data-slot=agility-canvas-empty]');
  assert.equal(box?.textContent?.replace(/\s+/g, ' '),
    'This page has no blocks yet.Start again gives you a page to write on.Start again');
  const start = /** @type {HTMLElement} */ (box?.querySelector('ui-button [data-slot=button]'));
  assert.equal(start.closest('ui-button')?.hasAttribute('disabled'), false, 'BarkUI makes it the canvas tab stop');
  start.click();
  assert.equal(resets, 1, 'Start again is Reset');

  // The reset draft comes back: the redraw drops the button, and the editor puts focus on the whole canvas.
  editor.section = page;
  draw();
  canvas.focus();
  await tick();
  assert.deepEqual(focused, ['h1'], 'focus goes to the first block, not the whole canvas');
  assert.equal(note(), 'Choose a block to edit it here. Double-click its words to write in the page.');
  editor.section = { ...page, blocks: [] };
  draw();
  await tick();
  assert.ok(canvas.querySelector('[data-slot=agility-canvas-empty] ui-button'), 'every empty draw gets Start again');
  editor.section = page;
  draw();
  canvas.focus();
  await tick();
  assert.deepEqual(focused, ['h1'], 'only a Start again moves focus');

  // How to write there: by mouse and by finger, and nothing of it on a page where one press opens "Title".
  const BY_MOUSE = 'Choose a block to edit it here. Double-click its words to write in the page.';
  const BY_TOUCH = 'Choose a block to edit it here. Tap its words twice to write in the page.';
  const use = (/** @type {string} */ pointerType) => doc.body.dispatchEvent(
    Object.assign(new window.Event('pointerdown', { bubbles: true }), { pointerType }));
  assert.equal(note(), BY_MOUSE);
  use('touch');
  assert.equal(note(), BY_TOUCH);
  const blank = createNewPage(), written = structuredClone(blank);
  written.blocks[1].text = 'Rent a boat.';
  editor.section = blank;
  draw();
  await tick();
  assert.equal(note(), 'Choose a block to edit it here.', 'a blank page, by touch');
  use('mouse');
  assert.equal(note(), 'Choose a block to edit it here.', 'and by mouse');
  // The first words are in the page while the next text is open: the line waits, so that it can't move the page.
  const text = doc.createElement('div');
  text.dataset.slot = 'agility-text';
  editor.section = written;
  draw();
  canvas.querySelector('[data-block-id=h1]')?.append(text);
  await tick();
  use('touch');
  assert.equal(note(), 'Choose a block to edit it here.', 'a text is open');
  text.remove();
  await tick();
  assert.equal(note(), BY_TOUCH, 'closed');
  editor.section = blank;
  draw();
  await tick();
  assert.equal(note(), 'Choose a block to edit it here.', 'emptied again');
});
