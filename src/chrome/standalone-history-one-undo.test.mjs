// Undo and Redo sit once on the page, in the editor's bar over the canvas. The History panel lists each step by
// what it was and repeats no Undo or Redo of its own.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { STANDALONE_HISTORY } from '../history/stack.js';
import { mountStandaloneHistory } from './standalone-history.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the History panel names each step and has no Undo or Redo of its own', () => {
  const { window } = new JSDOM('<!doctype html><main><div class="details"></div></main>');
  const doc = window.document;
  const steps = {
    undo: [{ rev: '3', label: 'Edit Heading “Harbour notes”' }, { rev: '2', label: 'Add Paragraph' }],
    redo: [{ rev: '4', label: 'Remove Image' }],
  };
  const el = /** @type {any} */ (doc.createElement('bp-agility'));
  el.rev = '3';
  el[STANDALONE_HISTORY] = () => ({ steps: (/** @type {'undo' | 'redo'} */ side) => steps[side] });
  doc.body.append(el);
  const history = mountStandaloneHistory(el, /** @type {any} */ ({}));
  history?.sync(false);
  const panel = /** @type {HTMLElement} */ (doc.querySelector('[data-slot=agility-history-panel]'));
  equal(panel.querySelector('h2')?.textContent, 'History');
  deepEqual([...panel.querySelectorAll('ui-toolbar, ui-toolbar-button, [aria-label=Undo], [aria-label=Redo]')], [],
    'no second Undo or Redo');
  deepEqual([...panel.querySelectorAll('li')].map((row) => row.textContent), [
    'Remove Image · Undone', 'Edit Heading “Harbour notes” · Current revision', 'Add Paragraph',
  ]);
});
