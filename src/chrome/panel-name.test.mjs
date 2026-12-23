// The panel says what it is about, in the words + Block and every message use, and what to do with several blocks.
import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { namePanel } from './panel-name.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

test('the heading is the chosen block’s type, how many are chosen, or unseen', (t) => {
  const { window } = new JSDOM('<bp-agility></bp-agility><section><h2>Block content</h2></section>');
  t.after(() => window.close());
  const doc = window.document, title = /** @type {HTMLElement} */ (doc.querySelector('h2'));
  const blocks = [{ id: 'h', type: 'heading' }, { id: 'i', type: 'figure' }, { id: 'j', type: 'image' },
    { id: 'l', type: 'list' }, { id: 'a', type: 'action' }];
  const editor = Object.assign(/** @type {any} */ (doc.querySelector('bp-agility')),
    { selected: [], section: { blocks } });
  const again = namePanel(editor, /** @type {HTMLElement} */ (doc.querySelector('section')));
  const said = (/** @type {string[]} */ ...ids) => {
    editor.selected = ids;
    editor.dispatchEvent(new window.Event('bp-agility:select'));
    return [title.textContent, title.hidden];
  };
  deepEqual(said(), ['Block content', true]);
  deepEqual(['h', 'i', 'j', 'l', 'a'].map((id) => said(id)[0]), ['Heading', 'Image', 'Image', 'List', 'Action']);
  deepEqual(said('h', 'l'), ['2 blocks', false]);
  editor.selected = []; // Reset, or a newer page: no word of a choice
  again();
  equal(title.hidden, true);
});
