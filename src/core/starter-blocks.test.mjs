// The blocks that hold a publish back, as an author adds them from + Block, and what each is told.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { starterBlocks, starterFix, starterStop } from './starter-blocks.js';

const page = (/** @type {any[]} */ ...blocks) => ({ section: { type: 'section', id: 's',
  blocks: blocks.map((block, i) => ({ id: `b${i + 1}`, ...block })) } });
const metric = (/** @type {string} */ title, /** @type {string} */ text) =>
  ({ type: 'callout', tone: 'metric', title, text });

test('every template’s own words hold a publish back, field by field; the starting page has none', () => {
  let tried = 0;
  for (const { metadata: { id }, members } of COMPOSITIONS) for (const { block } of members) {
    const record = /** @type {Record<string, any>} */ (block);
    // One field at a time keeps the template's words. What isn't words to write over: links, kinds and tones.
    for (const field of Object.keys(record).filter((key) => !['type', 'tone', 'kind', 'level', 'href'].includes(key))) {
      const left = [record[field]].flat().filter(Boolean);
      if (!left.length) continue;
      const own = Object.fromEntries(Object.entries(record).map(([key, value]) => [key,
        key === field || typeof value !== 'string' || ['type', 'tone', 'kind'].includes(key) ? value
          : key === 'href' ? 'https://barkpark.example/' : 'My own words']));
      equal(starterBlocks(page(own)).length, 1, `${id}: ${field} “${left[0]}”`);
      tried += 1;
    }
  }
  ok(tried >= 18, `${tried} fields`);
  deepEqual(starterBlocks({ section: createM1Page() }), []);
  equal(starterStop([]), null);
  equal(starterFix({}), null);
});

test('an author’s own “0 min” is no starter words; an old block with an untouched label still is', () => {
  deepEqual(starterBlocks(page(metric('0 min', 'Waiting time'))), []);
  const old = starterBlocks(page(metric('0 min', 'Say what this figure counts')));
  deepEqual(old, [{ id: 'b1', name: 'Metric “0 min”', words: 'Say what this figure counts' }]);
  equal(starterStop(old)?.what, '1 block still has starter words: “Say what this figure counts”. '
    + 'Write something else there, or delete the block.');
  equal(starterBlocks(page(metric('00 min', 'Waiting time'))).length, 1, 'the template’s figure is no answer');
});

test('it says how many are left and names the first; one changed letter or a deleted block is enough', () => {
  const heading = { type: 'heading', heading: ' Write a heading ', level: 2 };
  const words = { type: 'paragraph', text: 'Write a paragraph.' };
  deepEqual(starterStop(starterBlocks(page({ type: 'figure', caption: '' }, words, heading))), {
    what: '2 blocks still have starter words. The first says “Write a paragraph”. '
      + 'Write something else there, or delete the block.',
    short: '2 blocks with starter words: “Write a paragraph”. Write something else, or delete it.',
    note: 'Starter words in 2 blocks',
  });
  deepEqual(starterFix(page(words, heading))?.blocks,
    [{ id: 'b1', name: 'Paragraph “Write a paragraph”' }, { id: 'b2', name: 'Heading “Write a heading”' }]);
  const other = [{ ...words, text: 'Write a paragraph!' }, { ...heading, heading: 'Write a letter' }];
  deepEqual(starterBlocks(page(...other)), []);
});

test('a link that is still the template’s is no words, and words from a field count as readers see them', () => {
  const link = { type: 'action', label: 'Name this link', href: 'https://example.com/' };
  deepEqual(starterBlocks(page({ ...link, label: 'Plan your visit' })), []);
  deepEqual(starterBlocks(page(link)), [{ id: 'b1', name: 'Action “Name this link”', words: 'Name this link' }]);
  const bound = { type: 'heading', heading: 'Write a heading', level: 2, binding: { field: 'intro' } };
  const fields = [{ name: 'intro', title: 'Intro', type: 'string' }];
  deepEqual(starterBlocks({ ...page(bound), fields, values: { intro: 'Opening hours' } }), []);
  equal(starterBlocks({ ...page(bound), fields, values: { intro: 'Write a heading' } }).length, 1);
});
