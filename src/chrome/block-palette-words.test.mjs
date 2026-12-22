// The palette's words say what the author gets on every page: in an article each part of a layout has a row of its own,
// so no sentence promises columns or things side by side. The filter still finds both by those words.
import { deepEqual, doesNotMatch, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockPalette } from './block-palette.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('');
const { panel } = createBlockPalette(window.document, { onInsert() {} });
const shown = () => [...panel.querySelectorAll('[data-template-id]')].filter((item) => !item.hasAttribute('hidden'))
  .map((item) => item.getAttribute('data-template-id'));

test('no layout promises columns or things side by side', () => {
  const said = [...panel.querySelectorAll('[data-group=layouts] li p')].map((node) => node.textContent ?? '');
  ok(said.includes('Three numbers or short facts, each with a label.'));
  ok(said.includes('A heading, a text and an image.'));
  for (const words of said) doesNotMatch(words, /column|alongside|beside|next to/i);
});

test('the filter still finds them by the words they had', () => {
  const input = /** @type {HTMLInputElement} */ (panel.querySelector('input'));
  for (const [typed, id] of [['columns', 'metric-strip'], ['three columns', 'metric-strip'],
    ['alongside', 'split-feature'], ['feature text alongside an image', 'split-feature']]) {
    input.value = typed;
    input.dispatchEvent(new window.Event('input'));
    deepEqual(shown(), [id], typed);
  }
});
