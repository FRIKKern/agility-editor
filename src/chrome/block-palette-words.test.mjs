// The palette's words say what the author gets, in one short line. Two and three columns stand under "Side by side";
// the other layouts say what is in them, and the filter finds those that stand beside each other by such words too.
import { deepEqual, doesNotMatch, ok } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { createBlockPalette } from './block-palette.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('');
const { panel } = createBlockPalette(window.document, { onInsert() {} });
const shown = () => [...panel.querySelectorAll('[data-template-id]')].filter((item) => !item.hasAttribute('hidden'))
  .map((item) => item.getAttribute('data-template-id'));

test('the other layouts say what is in them, not where it stands', () => {
  const said = [...panel.querySelectorAll('[data-group=layouts] [aria-describedby]')]
    .map((row) => panel.querySelector(`#${row.getAttribute('aria-describedby')}`)?.textContent ?? '');
  ok(said.includes('Three numbers, each with a label'));
  ok(said.includes('Heading and text with an image'));
  for (const words of said) doesNotMatch(words, /column|alongside|beside|next to/i);
});

test('the filter finds columns by their number, and the other layouts by the words they had', () => {
  const input = /** @type {HTMLInputElement} */ (panel.querySelector('input'));
  const both = ['two-columns', 'three-columns'];
  for (const [typed, ...ids] of [['columns', ...both, 'metric-strip'],
    ['three columns', 'three-columns', 'metric-strip'],
    ['two columns', 'two-columns'], ['side by side', ...both], ['numbers columns', 'metric-strip'],
    ['alongside', 'split-feature'], ['feature text alongside an image', 'split-feature']]) {
    input.value = typed;
    input.dispatchEvent(new window.Event('input'));
    deepEqual(shown(), ids, typed);
  }
});
