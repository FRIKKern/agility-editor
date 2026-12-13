// Layout's Apply closes the rows the block leaves empty, as a drag and a key move do (PR 433): Row 2 on the top
// block lands it back in row 1. The Row field then shows where the block is, not the "2" typed, and a status under the
// Row box says why, in a key move's words. On main the field kept "2" and nothing was said.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { resolvePlaces } from '../canvas/grid.js';
import { createM1Page } from '../model/m1-page.js';
import { applyOp } from '../ops/place.js';
import { mountPlaceFields } from './block-inspector-place.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

/** A panel with Layout mounted over an editor whose apply applies the ops. */
function mounted() {
  const { window } = new JSDOM();
  const { document } = window;
  const editor = Object.assign(document.createElement('bp-agility'), {
    section: createM1Page(), selected: ['h1'], frame: 'wide', fields: [],
    apply(/** @type {any[]} */ ops) {
      editor.section = ops.reduce((next, op) => applyOp(next, op).section, editor.section);
      editor.dispatchEvent(new window.Event('bp-agility:ops'));
      return true;
    },
    focusBlock: () => true,
  });
  const panel = document.createElement('section');
  panel.appendChild(document.createElement('div')).dataset.slot = 'agility-block-actions';
  document.body.append(panel);
  mountPlaceFields(document, /** @type {any} */ (editor), panel, () => false);
  const input = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (panel.querySelector(`[name=${name}]`));
  const said = /** @type {HTMLElement} */ (panel.querySelector('[data-slot=agility-place-said]'));
  /** Types `value` into `name` and presses Enter there. */
  const enter = (/** @type {string} */ name, /** @type {string} */ value) => {
    input(name).value = value;
    input(name).dispatchEvent(new window.Event('input', { bubbles: true }));
    input(name).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  };
  return { window, editor, input, said, enter };
}

test('Row 2 on the top block: the field shows the row it lands in, and the editor says the empty row closed', (t) => {
  const { window, editor, input, said, enter } = mounted();
  t.after(() => window.close());
  const [r0, c0] = resolvePlaces(editor.section, 'wide').h1.area;
  assert.equal(r0, 1, 'the heading starts in row 1');
  assert.equal(said.getAttribute('role'), 'status');
  assert.equal(said.textContent, '');

  enter('row', '2');
  assert.equal(resolvePlaces(editor.section, 'wide').h1.area[0], 1, 'the row it left closed under it');
  assert.equal(input('row').value, '1', 'the Row field shows where the block is');
  assert.equal(said.textContent, `Row 1, column ${c0}. The empty row above it closes.`);

  // A move that closes nothing says nothing of rows; another block clears the words.
  enter('col', String(c0 + 1));
  assert.equal(input('col').value, String(c0 + 1));
  assert.equal(said.textContent, '');
  enter('row', '2');
  assert.match(said.textContent ?? '', /^Row 1, .*closes\.$/);
  editor.selected = ['p1'];
  editor.dispatchEvent(new window.Event('bp-agility:select'));
  assert.equal(said.textContent, '', 'another block\'s Layout starts without the words');
});

test('an Apply the editor refuses keeps the numbers typed and says nothing', (t) => {
  const { window, editor, input, said, enter } = mounted();
  t.after(() => window.close());
  editor.apply = () => false;
  enter('row', '2');
  assert.equal(input('row').value, '2');
  assert.equal(said.textContent, '');
});
