import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createHistoryPanel } from './history-panel.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the History panel says what its Undo and Redo would do, as the editor bar does', () => {
  const { document } = new JSDOM('').window;
  const { panel, sync } = createHistoryPanel(document, { onUndo() {}, onRedo() {} });
  const said = () => [.../** @type {NodeListOf<HTMLElement>} */ (panel.querySelectorAll('[data-slot=toolbar-button]'))]
    .map((slot) => [slot.textContent, slot.title, slot.getAttribute('aria-description')]);
  sync({ undoSteps: [{ label: 'Edited Heading “Harbour notes”', actor: 'person' }],
    redoSteps: [{ label: 'Deleted Paragraph “Shapes snap…”', actor: 'person' }] });
  deepEqual(said(), [
    ['Undo', 'Undo: edit to Heading “Harbour notes”', 'Undo: edit to Heading “Harbour notes”'],
    ['Redo', 'Redo: delete Paragraph “Shapes snap…”', 'Redo: delete Paragraph “Shapes snap…”'],
  ]);
  sync({});
  deepEqual(said(), [['Undo', 'Undo', ''], ['Redo', 'Redo', '']], 'with no step, a button is its name alone');
});

test('a panel given neither Undo nor Redo has no toolbar: the host steps them elsewhere', () => {
  const { document } = new JSDOM('').window;
  const { panel } = createHistoryPanel(document, { onRestore() {} });
  equal(panel.querySelector('ui-toolbar'), null);
  equal(panel.firstElementChild?.textContent, 'No edits yet.');
});
