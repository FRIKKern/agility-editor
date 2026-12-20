import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { measuredStyle, measureWidth } from '../src/canvas/reader-type.js';
import { blockHtml } from '../src/canvas/page-render.js';
import { matrix, ordinary } from '../test-support/type-matrix.mjs';

test('only the six strong title styles opt into Linux spacing, inside the original measure', () => {
  const { section } = matrix(ordinary);
  const seen = [];
  for (const block of section.blocks) {
    const html = blockHtml(block, undefined, new Set());
    const { document } = new JSDOM(html).window;
    for (const el of document.querySelectorAll('[style*="--agility-title-space"]')) {
      seen.push(block.type + '/' + el.localName);
      equal(el.textContent, ordinary);
      equal(el.style.maxInlineSize, '50.5ch');
    }
  }
  deepEqual(seen.sort(), ['callout/strong', 'expandable/summary', 'form/strong', 'heading/h2', 'steps/strong',
    'tabs/summary']);
  for (const level of [1, 3, 4, 5, 6]) {
    const block = { id: 'title', type: 'heading', level, heading: ordinary };
    ok(!blockHtml(block, undefined, new Set()).includes('--agility-title-space'));
  }
});

test('a single tight window prevents compact spacing, even in a title with the full cap', () => {
  const title = text => measuredStyle(text, '', 'inline', true);
  const broad = 'W'.repeat(100);
  match(title(ordinary), /--agility-title-space:/);
  equal(measureWidth(ordinary), '50.5ch');
  for (const middle of ['L'.repeat(81), 'il'.repeat(41), 'W  W', 'ˡⁱ', 'e\u0301', '\u200b']) {
    const text = broad + middle + broad;
    if (middle.startsWith('L')) equal(measureWidth(text), '51ch');
    equal(title(text), measuredStyle(text, '', 'inline'), middle);
  }
});
