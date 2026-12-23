// The blocks that hold a publish back, as an author adds them from + Block, and what each is told.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import { COMPOSITIONS } from './block-template-catalog.js';
import { starterBlocks, starterFix, starterStop } from './starter-blocks.js';
import { starterStops } from '../../test-support/bar-sentences.mjs';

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
  deepEqual(old.map(({ name, words }) => [name, words]), [['Metric “0 min”', 'Say what this figure counts']]);
  equal(starterStop(old)?.what, '1 block still has starter words: “Say what this figure counts”. '
    + 'Write something else there.', 'the page’s only block can’t be deleted');
  equal(starterBlocks(page(metric('00 min', 'Waiting time'))).length, 1, 'the template’s figure is no answer');
});

test('it says how many are left and names the first; one changed letter or a deleted block is enough', () => {
  const heading = { type: 'heading', heading: ' Write a heading ', level: 2 };
  const words = { type: 'paragraph', text: 'Write a paragraph.' };
  deepEqual(starterStop(starterBlocks(page({ type: 'figure', caption: '' }, words, heading))), {
    what: '2 blocks still have starter words. The first says “Write a paragraph”. '
      + 'Write something else there, or delete the block.',
    short: '2 blocks have starter words.',
    note: 'Starter words in 2 blocks',
  });
  deepEqual(starterFix(page(words, heading))?.blocks,
    [{ id: 'b1', name: 'Paragraph “Write a paragraph”' }, { id: 'b2', name: 'Heading “Write a heading”' }]);
  const other = [{ ...words, text: 'Write a paragraph!' }, { ...heading, heading: 'Write a letter' }];
  deepEqual(starterBlocks(page(...other)), []);
});

test('a link to the template’s own address counts, and no other address does', () => {
  const link = { type: 'action', label: 'Plan your visit', href: 'https://example.com/' };
  const own = { ...link, href: 'https://barkpark.example/' }, end = { type: 'paragraph', text: 'See you there.' };
  deepEqual(starterStop(starterBlocks(page(link, end))), {
    what: 'Action “Plan your visit” still leads to the example address, https://example.com/. '
      + 'Give the link an address of its own, or delete the block.',
    short: 'Action links to example.com.',
    note: 'Example address in 1 block',
  });
  equal(starterStop(starterBlocks(page({ ...link, label: 'Name this link' }, end)))?.what, '1 block still has starter '
    + 'words: “Name this link”, and its link leads to the example address. Write something else there, and give the '
    + 'link an address of its own, or delete the block.');
  const mixed = starterStop(starterBlocks(page(link, { type: 'heading', heading: 'Write a heading', level: 2 })));
  match(mixed?.what ?? '', /^2 blocks still have starter words or the example address\. The first is Action “Plan /);
  equal(mixed?.note, 'Starter words or link in 2 blocks');
  // The field to open: the link's, once the words are written.
  deepEqual(starterFix(page(link, end))?.blocks, [{ id: 'b1', name: 'Action “Plan your visit”', field: 'href' }]);
  deepEqual(starterFix(page({ ...link, label: 'Name this link' }))?.blocks,
    [{ id: 'b1', name: 'Action “Name this link”' }]);
  for (const href of ['https://example.com/visit', 'https://www.example.com/', 'http://example.com/',
    'https://example.com/?from=mail', 'https://example.org/']) {
    deepEqual(starterBlocks(page({ ...link, href })), [], href);
  }
  deepEqual(starterBlocks(page(own, { ...link, type: 'link' })), [], 'only the kind of block it came in');
});

test('words from a field count as readers see them', () => {
  const bound = { type: 'heading', heading: 'Write a heading', level: 2, binding: { field: 'intro' } };
  const fields = [{ name: 'intro', title: 'Intro', type: 'string' }];
  deepEqual(starterBlocks({ ...page(bound), fields, values: { intro: 'Opening hours' } }), []);
  equal(starterBlocks({ ...page(bound), fields, values: { intro: 'Write a heading' } }).length, 1);
});

const first = (/** @type {any} */ block) => starterBlocks(page(block))[0]?.words;

test('a list counts as readers see it: with a tick, or below another; the old template’s only all three', () => {
  const list = (/** @type {any[]} */ ...items) => first({ type: 'list', items });
  equal(list('Bring water', { text: 'Write the first point.', checked: true }), 'Write the first point');
  equal(list({ text: 'Bring', children: [{ type: 'list', items: ['Write the second point.'] }] }),
    'Write the second point');
  const old = ['First point', 'Second point', 'Third point'];
  equal(list(...old), 'First point');
  equal(list({ text: old[0], checked: false }, old[1], old[2], 'Another'), 'First point');
  equal(list(old[0], 'Bring water', old[2]), undefined, 'an author may well write these');
});

test('a form counts its intro under each name it can have, and its question; not words that no reader gets', () => {
  const form = { type: 'form', title: 'Trail day', questions: [{ id: 'q', type: 'text', prompt: 'Your name' }] };
  for (const name of ['intro', 'text', 'description']) {
    equal(first({ ...form, [name]: 'Add form instructions.' }), 'Add form instructions', name);
  }
  equal(first({ ...form, intro: 'Tell us if you can come.', text: 'Add form instructions.' }), undefined, 'unseen');
  equal(first({ ...form, questions: [...form.questions, { id: 'r', label: 'Write your question' }] }),
    'Write your question');
  equal(first({ ...form, questions: [{ id: 'q', prompt: 'Your response' }] }), undefined);
});

test('in a block filled from a field the way out is the one that is open', () => {
  const fields = [{ name: 'intro', title: 'Intro', type: 'string' }], binding = { field: 'intro', mode: 'text' };
  const next = (/** @type {any} */ block, /** @type {string} */ value) =>
    starterBlocks({ ...page({ ...block, binding }), fields, values: { intro: value } })[0]?.next;
  equal(next({ type: 'heading', heading: 'Old', level: 2 }, 'Write a heading'),
    'The words come from “Intro”. Change them there, or stop filling the block and write something else.');
  equal(next(metric('00%', 'Say what this figure counts'), 'Visitors'), 'Write something else there.');
  equal(next({ type: 'form', title: 'Trail day', intro: 'Add form instructions.' }, 'Open today'),
    'The block is filled from “Intro”. Stop filling it, then write something else there.', 'readers get the intro');
  equal(next({ type: 'list', items: ['Write the first point.'] }, 'Open today'), undefined);
});

test('in little room it says what is wrong in one line, with how many blocks', () => {
  const said = starterStops(), shorts = new Set(said.map(({ short }) => short));
  for (const short of shorts) ok(short.length <= 42, `${short.length}: ${short}`);
  deepEqual([...shorts], ['1 block has starter words.', '2 blocks have starter words.',
    '120 blocks have starter words.', 'Action links to example.com.', '2 blocks link to example.com.',
    '121 blocks have starter words or link.', '2 blocks have starter words or link.',
    '1 block has starter words and link.', '2 blocks have starter words and link.', '1 filled block has starter words.',
    '1 block has starter words from a field.', 'Action gets example.com from a field.']);
  ok(said.every(({ what }) => /starter words|example address/.test(what)));
  equal(said[9].note, 'Starter words and link in 1 block');
});

test('words that the editor only shows: the advice is what the author can do', () => {
  const next = (/** @type {any[]} */ ...blocks) => starterBlocks(page(...blocks))[0]?.next;
  const end = { type: 'paragraph', text: 'See you there.' };
  const rich = (/** @type {any[]} */ ...content) => ({ blocks: content.map((runs) => ({ type: 'paragraph',
    content: runs })) });
  const run = (/** @type {string} */ text) => ({ type: 'text', text });
  const nested = { type: 'list', items: [{ text: 'Bring', children: [{ type: 'list',
    items: ['Write the first point.'] }] }] };
  const quote = { type: 'quote', content: [{ type: 'text', text: 'Add a quotation' }] };
  for (const block of [nested, quote]) {
    equal(next(block), 'Its words can’t be changed here. Add another block, then delete this one.');
    equal(next(block, end), 'Its words can’t be changed here. Delete the block.');
  }
  // One rich paragraph has an editor of its own.
  equal(next({ type: 'paragraph', content: rich([run('Write a paragraph.')]) }), 'Write something else there.');
});
