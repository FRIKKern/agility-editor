// ⌘Z or ⌘⇧Z on a block that undoes or redoes Reset keeps the author's place: the redraw drops the block's focus onto
// the whole canvas, and it goes back to the block with the same id, or else to the first block.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { barUndo, createChromeBar } from './bar.js';
import { mountReset } from './standalone-reset.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const blocks = (/** @type {string[]} */ ids) => ids.map((id) => ({ id, type: 'paragraph', text: id }));

test('Undo reset and Redo of Reset from a block put focus back on a block, not on the whole canvas', async (t) => {
  const { window } = new JSDOM('<ui-button><button type="button" data-slot="button" id="more">More</button></ui-button>'
    + '<ui-button id="reset"><button type="button" data-slot="button">Reset</button></ui-button>'
    + '<ui-dialog id="reset-dialog"></ui-dialog><p id="reset-detail"></p>'
    + '<p id="reset-status"></p>'
    + '<ui-button id="undo-reset"><button type="button" data-slot="button">Undo reset</button></ui-button>'
    + '<bp-agility><div data-slot="agility-canvas" tabindex="-1"></div></bp-agility>');
  t.after(() => window.close());
  const { document: doc } = window;
  const canvas = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-canvas]'));
  const { bar, sync } = createChromeBar(doc, { frame: 'wide', onFrame() {}, onUndo() {}, onRedo() {} });
  canvas.before(bar);
  sync(/** @type {any} */ ({ frame: 'wide', canUndo: false, canRedo: false, readOnly: false }));
  const block = (/** @type {string} */ id) => /** @type {HTMLElement | null} */ (
    canvas.querySelector(`[data-block-id="${id}"]`));
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')), {
    focusBlock: (/** @type {string} */ id) => { block(id)?.focus(); return Boolean(block(id)); },
  });
  /** @type {{ id: string }[]} */ let page = [];
  // As the editor draws a new section: nothing is selected, and focus that was on the canvas goes to the canvas.
  const draw = (/** @type {{ id: string }[]} */ next) => {
    const had = canvas.contains(doc.activeElement);
    page = next;
    canvas.replaceChildren(...next.map(({ id }) => {
      const node = Object.assign(doc.createElement('div'), { tabIndex: -1 });
      Object.assign(node.dataset, { slot: 'agility-block', blockId: id });
      return node;
    }));
    if (had) canvas.focus();
  };
  const start = blocks(['h1', 'p1', 'a1']);
  draw(blocks(['h1', 'p1', 'mine', 'a1']));
  mountReset(doc, /** @type {any} */ ({
    isBusy: () => false, isStart: () => false, current: () => ({ section: { blocks: page }, fields: [] }),
    reset: async () => (draw(start), { section: { blocks: start } }),
    restore: async (/** @type {any} */ kept) => (draw(kept.section.blocks), { section: kept.section }),
    focusEditor: () => editor.focus(),
  }));
  const focused = () => doc.activeElement?.getAttribute('data-block-id') ?? doc.activeElement?.id;
  const settle = () => new Promise((done) => setTimeout(done));

  // Reset from More: focus stays off the canvas.
  /** @type {HTMLElement} */ (doc.getElementById('more')).focus();
  doc.getElementById('reset-dialog')?.dispatchEvent(new window.CustomEvent('openchange',
    { detail: { value: false, returnValue: 'reset' } }));
  await settle();
  assert.deepEqual(page.map(({ id }) => id), ['h1', 'p1', 'a1']);
  assert.equal(focused(), 'more', 'a reset from More leaves focus on More');

  // ⌘Z on p1: the page comes back, and focus with it to p1.
  block('p1')?.focus();
  barUndo(editor);
  await settle();
  assert.equal(page.length, 4, 'Undo reset brought the page back');
  assert.equal(focused(), 'p1', 'the block that had focus has it again');

  // ⌘⇧Z on mine, which the reset removes: focus goes to the first block.
  block('mine')?.focus();
  barUndo(editor, 'redo');
  await settle();
  assert.equal(page.length, 3, 'Redo resets again');
  assert.equal(focused(), 'h1', 'a block the reset removed hands focus to the first block');

  // ⌘Z with focus on the whole canvas: the first block.
  canvas.focus();
  barUndo(editor);
  await settle();
  assert.equal(focused(), 'h1');

  // The bar's Undo keeps its own focus.
  const redo = /** @type {HTMLElement} */ (bar.querySelector('ui-button[aria-label=Redo] [data-slot=button]'));
  redo.tabIndex = 0;
  redo.focus();
  barUndo(editor, 'redo');
  await settle();
  assert.equal(doc.activeElement, redo, 'a press on the bar keeps focus on the bar');
});
