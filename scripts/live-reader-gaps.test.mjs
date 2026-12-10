// What the live page writes for a block readers miss (`readerGap`): an empty grid cell, so its track collapses as an
// empty block's does, with no placeholder, caption, stored words or id. The canvas keeps the placeholder.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { renderLive } from './lib/dev-live-page.mjs';

const CELL = '<div data-slot="agility-block"></div>';

/** The page's cells, in block order. @param {any} section @param {any[]} [fields] */
function cells(section, fields = []) {
  const html = renderLive({ section, fields }, 'wide', '');
  return [...html.matchAll(/<div data-slot="agility-block">(.*?)<\/div>\n/gs)].map(([cell]) => cell.trim());
}

test('a bound heading with no value and an image with no source leave empty cells; the rest are drawn', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title' };
  delete section.blocks[2].src;
  const drawn = cells(section, [{ name: 'title', title: 'Page title' }]);
  equal(drawn.length, section.blocks.length, 'each block keeps its cell, so the grid keeps its places');
  equal(drawn[0], CELL);
  equal(drawn[2], CELL);
  ok(drawn[1].includes('Start with a shape') && drawn[3].includes('Return to the top'), drawn.join('\n'));
  const page = drawn.join('\n');
  for (const words of ['no value yet', 'No image yet', 'Welcome', 'A study in simple shapes.', 'data-block="h1"']) {
    ok(!page.includes(words), words);
  }
});

test('a value-less binding with a fallback, and an image with a source, are drawn as before', () => {
  const section = createM1Page();
  section.blocks[0].binding = { field: 'title', fallback: 'Welcome back' };
  const drawn = cells(section);
  ok(drawn[0].includes('Welcome back') && drawn[2].includes('<img data-block="img"'), drawn.join('\n'));
  ok(!drawn.includes(CELL));
});
